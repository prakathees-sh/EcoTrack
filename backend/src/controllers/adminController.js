import { getDatabase } from '../db/index.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  computeCategoryDistribution,
  computeCollectorPerformance,
  computeHotspotClusters,
  computePriorityDistribution,
  computeReportingTrends,
  computeSummaryMetrics,
  enrichReportWithLivePriority,
} from '../utils/analytics.js';
import {
  PRIORITY_CONFIG,
  PRIORITY_LEVELS,
  SEVERITY_LEVELS,
  calculatePriority,
  countNearbyUnresolved,
  getDefaultScoreForLevel,
  getEffectivePriority,
  getPriorityLevelForScore,
} from '../utils/priorityEngine.js';
import { generateAssignmentCode, generateQrDataUrl } from '../utils/qrCode.js';

const parseReportId = (raw) => {
  const reportId = Number.parseInt(raw, 10);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    throw new AppError('Invalid report ID.', 400, 'VALIDATION_ERROR');
  }
  return reportId;
};

const getCollectorAvailability = (activeAssignments) => {
  if (activeAssignments >= 5) return 'high_load';
  if (activeAssignments >= 2) return 'busy';
  return 'available';
};

const ADMIN_REPORT_SELECT = `
  SELECT
    r.*,
    citizen.full_name AS citizen_name,
    citizen.email AS citizen_email,
    verifier.full_name AS verified_by_name,
    rejector.full_name AS rejected_by_name,
    collector.full_name AS assigned_collector_name,
    collector.email AS assigned_collector_email,
    assigner.full_name AS assigned_by_name,
    overrider.full_name AS priority_override_by_name,
    resolver.full_name AS resolved_by_name
  FROM waste_reports r
  LEFT JOIN users citizen ON citizen.id = r.citizen_id
  LEFT JOIN users verifier ON verifier.id = r.verified_by
  LEFT JOIN users rejector ON rejector.id = r.rejected_by
  LEFT JOIN users collector ON collector.id = r.assigned_collector_id
  LEFT JOIN users assigner ON assigner.id = r.assigned_by
  LEFT JOIN users overrider ON overrider.id = r.priority_override_by
  LEFT JOIN users resolver ON resolver.id = r.resolved_by
`;

const mapAdminReport = (row, allRows = null) => {
  const priority = allRows
    ? enrichReportWithLivePriority(row, allRows)
    : getEffectivePriority(row);

  return {
    id: row.id,
    citizenId: row.citizen_id,
    citizenName: row.citizen_name || 'Citizen',
    citizenEmail: row.citizen_email || '',
    category: row.category,
    description: row.description,
    latitude: row.latitude,
    longitude: row.longitude,
    imagePath: row.image_path,
    status: row.status,
    verificationStatus: row.verification_status || 'pending',
    verifiedBy: row.verified_by ?? null,
    verifiedByName: row.verified_by_name || null,
    verifiedAt: row.verified_at || null,
    rejectionReason: row.rejection_reason || null,
    rejectedBy: row.rejected_by ?? null,
    rejectedByName: row.rejected_by_name || null,
    rejectedAt: row.rejected_at || null,
    severityLevel: row.severity_level || 'unassessed',
    nearSensitiveLocation: Boolean(row.near_sensitive_location),
    priority: {
      ...priority,
      overrideByName: row.priority_override_by_name || null,
    },
    assignedCollector: row.assigned_collector_id
      ? {
          id: row.assigned_collector_id,
          fullName: row.assigned_collector_name || 'Collector',
          email: row.assigned_collector_email || '',
          assignedByName: row.assigned_by_name || null,
          assignedAt: row.assigned_at || null,
        }
      : null,
    collection: {
      startedAt: row.collection_started_at || null,
      collectedAt: row.collected_at || null,
      proofImagePath: row.proof_image_path || null,
      notes: row.collection_notes || null,
      resolvedAt: row.resolved_at || null,
      resolvedByName: row.resolved_by_name || null,
      resolutionNotes: row.resolution_notes || null,
      recollectionReason: row.recollection_reason || null,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const fetchCollectorSummaries = (db) => {
  const rows = db
    .prepare(
      `SELECT
         u.id,
         u.full_name,
         u.email,
         u.status,
         COUNT(CASE WHEN r.status = 'assigned' THEN 1 END) AS active_assignments
       FROM users u
       LEFT JOIN waste_reports r ON r.assigned_collector_id = u.id
       WHERE u.role = 'collector' AND u.status = 'active'
       GROUP BY u.id
       ORDER BY active_assignments ASC, u.full_name ASC`
    )
    .all();

  return rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    status: row.status,
    activeAssignments: Number(row.active_assignments || 0),
    availability: getCollectorAvailability(Number(row.active_assignments || 0)),
  }));
};

const recordStatusHistory = (db, { reportId, fromStatus, toStatus, action, note, performedBy }) => {
  db.prepare(
    `INSERT INTO report_status_history (
      report_id, from_status, to_status, action, note, performed_by
    ) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(reportId, fromStatus, toStatus, action, note || null, performedBy);
};

const fetchReportHistory = (db, reportId) =>
  db
    .prepare(
      `SELECT
         h.id,
         h.from_status,
         h.to_status,
         h.action,
         h.note,
         h.performed_by,
         h.created_at,
         u.full_name AS performed_by_name,
         u.role AS performed_by_role
       FROM report_status_history h
       LEFT JOIN users u ON u.id = h.performed_by
       WHERE h.report_id = ?
       ORDER BY h.created_at DESC, h.id DESC`
    )
    .all(reportId)
    .map((row) => ({
      id: row.id,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      action: row.action,
      note: row.note,
      performedBy: row.performed_by,
      performedByName: row.performed_by_name || 'Unknown',
      performedByRole: row.performed_by_role || 'user',
      createdAt: row.created_at,
    }));

const fetchAssignmentHistory = (db, reportId) =>
  db
    .prepare(
      `SELECT
         a.id,
         a.collector_id,
         c.full_name AS collector_name,
         a.assigned_by,
         u.full_name AS assigned_by_name,
         a.reason,
         a.verification_code,
         a.verified_by_collector_at,
         a.collection_started_at,
         a.proof_image_path,
         a.collection_notes,
         a.collected_at,
         a.resolution_decision,
         a.resolution_reason,
         a.resolved_at,
         a.is_active,
         a.created_at,
         a.ended_at
       FROM report_assignments a
       LEFT JOIN users c ON c.id = a.collector_id
       LEFT JOIN users u ON u.id = a.assigned_by
       WHERE a.report_id = ?
       ORDER BY a.created_at DESC, a.id DESC`
    )
    .all(reportId)
    .map((row) => ({
      id: row.id,
      collectorId: row.collector_id,
      collectorName: row.collector_name || 'Collector',
      assignedBy: row.assigned_by,
      assignedByName: row.assigned_by_name || 'Admin',
      reason: row.reason || null,
      verificationCode: row.verification_code || null,
      verifiedByCollectorAt: row.verified_by_collector_at || null,
      collectionStartedAt: row.collection_started_at || null,
      proofImagePath: row.proof_image_path || null,
      collectionNotes: row.collection_notes || null,
      collectedAt: row.collected_at || null,
      resolutionDecision: row.resolution_decision || null,
      resolutionReason: row.resolution_reason || null,
      resolvedAt: row.resolved_at || null,
      isActive: Boolean(row.is_active),
      createdAt: row.created_at,
      endedAt: row.ended_at || null,
    }));

const fetchFullAdminReport = async (db, reportId) => {
  const row = db.prepare(`${ADMIN_REPORT_SELECT} WHERE r.id = ?`).get(reportId);
  if (!row) {
    throw new AppError('Report not found.', 404, 'NOT_FOUND');
  }
  const allRowsForProximity = db
    .prepare(`SELECT id, status, latitude, longitude FROM waste_reports`)
    .all();
  const assignmentHistory = fetchAssignmentHistory(db, reportId);
  const activeAssignment = assignmentHistory.find((a) => a.isActive) || null;
  const assignmentQr = activeAssignment?.verificationCode
    ? {
        code: activeAssignment.verificationCode,
        dataUrl: await generateQrDataUrl(activeAssignment.verificationCode),
        verifiedByCollectorAt: activeAssignment.verifiedByCollectorAt || null,
      }
    : null;

  return {
    ...mapAdminReport(row, allRowsForProximity),
    assignmentQr,
    statusHistory: fetchReportHistory(db, reportId),
    assignmentHistory,
  };
};

export const getAdminDashboard = (_req, res, next) => {
  try {
    const db = getDatabase();
    const allRows = db.prepare(`${ADMIN_REPORT_SELECT} ORDER BY r.created_at DESC, r.id DESC`).all();
    const reports = allRows.map(mapAdminReport);

    const summary = {
      totalReports: reports.length,
      awaitingReview: reports.filter(
        (r) => r.status === 'submitted' || r.status === 'under_review'
      ).length,
      assignedReports: reports.filter((r) => r.status === 'assigned').length,
      collectedAwaitingResolution: reports.filter((r) => r.status === 'collected').length,
      resolvedReports: reports.filter((r) => r.status === 'resolved').length,
      rejectedReports: reports.filter((r) => r.status === 'rejected').length,
      verifiedAwaitingAssignment: reports.filter(
        (r) => r.verificationStatus === 'verified' && r.status === 'under_review'
      ).length,
      highPriorityCount: reports.filter(
        (r) =>
          (r.priority.level === 'high' || r.priority.level === 'critical') &&
          r.status !== 'resolved' &&
          r.status !== 'rejected'
      ).length,
    };

    const recentReports = reports.slice(0, 6);

    const highPriorityReports = reports
      .filter(
        (r) =>
          (r.priority.level === 'high' || r.priority.level === 'critical') &&
          r.status !== 'resolved' &&
          r.status !== 'rejected'
      )
      .sort((a, b) => b.priority.score - a.priority.score || b.id - a.id)
      .slice(0, 5);

    const awaitingAssignmentReports = reports
      .filter((r) => r.verificationStatus === 'verified' && r.status === 'under_review')
      .sort((a, b) => b.priority.score - a.priority.score || a.id - b.id)
      .slice(0, 5);

    const collectors = fetchCollectorSummaries(db);

    res.status(200).json({
      summary,
      recentReports,
      highPriorityReports,
      awaitingAssignmentReports,
      collectors,
      priorityConfig: PRIORITY_CONFIG,
    });
  } catch (error) {
    next(error);
  }
};

export const listAdminReports = (req, res, next) => {
  try {
    const db = getDatabase();
    const {
      search = '',
      status = '',
      category = '',
      priority = '',
      verification = '',
      sort = 'newest',
    } = req.query;

    const allRows = db.prepare(`${ADMIN_REPORT_SELECT} ORDER BY r.created_at DESC, r.id DESC`).all();
    let reports = allRows.map((row) => mapAdminReport(row, allRows));

    const queryText = String(search).trim().toLowerCase();
    if (queryText) {
      reports = reports.filter(
        (r) =>
          String(r.id).includes(queryText) ||
          r.category.toLowerCase().includes(queryText) ||
          r.description.toLowerCase().includes(queryText) ||
          r.citizenName.toLowerCase().includes(queryText) ||
          (r.assignedCollector?.fullName || '').toLowerCase().includes(queryText)
      );
    }

    if (status && status !== 'all') {
      reports = reports.filter((r) => r.status === status);
    }

    if (category && category !== 'all') {
      reports = reports.filter((r) => r.category === category);
    }

    if (priority && priority !== 'all') {
      reports = reports.filter((r) => r.priority.level === priority);
    }

    if (verification && verification !== 'all') {
      reports = reports.filter((r) => r.verificationStatus === verification);
    }

    switch (sort) {
      case 'oldest':
        reports.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
        break;
      case 'priority_desc':
        reports.sort((a, b) => b.priority.score - a.priority.score || b.id - a.id);
        break;
      case 'priority_asc':
        reports.sort((a, b) => a.priority.score - b.priority.score || a.id - b.id);
        break;
      case 'newest':
      default:
        reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
        break;
    }

    res.status(200).json({
      reports,
      priorityConfig: PRIORITY_CONFIG,
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminReportById = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const db = getDatabase();
    const report = await fetchFullAdminReport(db, reportId);
    res.status(200).json({
      report,
      priorityConfig: PRIORITY_CONFIG,
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminAnalytics = (req, res, next) => {
  try {
    const db = getDatabase();
    const trend = req.query.trend === 'weekly' ? 'weekly' : 'daily';

    const rawReports = db
      .prepare(
        `SELECT id, category, status, latitude, longitude, severity_level,
                near_sensitive_location, priority_score, priority_level, priority_factors,
                priority_override_score, priority_override_level, priority_override_reason,
                assigned_collector_id, created_at, resolved_at
         FROM waste_reports
         ORDER BY created_at DESC, id DESC`
      )
      .all();

    const now = new Date();
    const enrichedById = new Map();
    const enrichedReports = rawReports.map((row) => {
      const priority = enrichReportWithLivePriority(row, rawReports, now);
      const item = { id: row.id, status: row.status, category: row.category, priority };
      enrichedById.set(row.id, item);
      return item;
    });

    const collectors = db
      .prepare(`SELECT id, full_name, email FROM users WHERE role = 'collector' AND status = 'active' ORDER BY full_name ASC`)
      .all();

    // Explicitly omit collection_notes, verification_code, and private staff notes
    const assignments = db
      .prepare(
        `SELECT id, report_id, collector_id, collection_started_at, collected_at, is_active
         FROM report_assignments`
      )
      .all();

    const summary = computeSummaryMetrics(rawReports);
    const categoryDistribution = computeCategoryDistribution(rawReports);
    const priorityDistribution = computePriorityDistribution(enrichedReports);
    const trends = computeReportingTrends(rawReports, trend);
    const hotspots = computeHotspotClusters(rawReports, enrichedById, {
      radiusKm: PRIORITY_CONFIG.nearbyRadiusKm,
      minReports: 2,
    });
    const collectorPerformance = computeCollectorPerformance(collectors, rawReports, assignments);

    res.status(200).json({
      summary,
      categoryDistribution,
      priorityDistribution,
      trends: {
        granularity: trend,
        points: trends,
      },
      hotspots: {
        radiusKm: PRIORITY_CONFIG.nearbyRadiusKm,
        minReports: 2,
        clusters: hotspots,
      },
      collectorPerformance,
      priorityConfig: PRIORITY_CONFIG,
    });
  } catch (error) {
    next(error);
  }
};

export const listCollectors = (_req, res, next) => {
  try {
    const db = getDatabase();
    res.status(200).json({
      collectors: fetchCollectorSummaries(db),
    });
  } catch (error) {
    next(error);
  }
};

export const startReportReview = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      if (existing.status !== 'submitted') {
        throw new AppError(
          `Cannot start review when report status is "${existing.status}". Only submitted reports can move to under review.`,
          409,
          'INVALID_TRANSITION'
        );
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE waste_reports
         SET status = 'under_review', updated_at = ?
         WHERE id = ?`
      ).run(nowIso, reportId);

      recordStatusHistory(db, {
        reportId,
        fromStatus: existing.status,
        toStatus: 'under_review',
        action: 'review_started',
        note: typeof req.body?.note === 'string' && req.body.note.trim()
          ? req.body.note.trim()
          : 'Admin started reviewing this report.',
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Report is now under review.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const verifyReport = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      if (existing.status !== 'under_review') {
        throw new AppError(
          'Only reports currently under review can be verified. Start reviewing the report first.',
          409,
          'INVALID_TRANSITION'
        );
      }

      if (existing.verification_status === 'verified') {
        throw new AppError('This report has already been verified.', 409, 'ALREADY_VERIFIED');
      }

      const severityLevel =
        req.body?.severityLevel && SEVERITY_LEVELS.includes(req.body.severityLevel)
          ? req.body.severityLevel
          : existing.severity_level || 'unassessed';

      const nearSensitiveLocation =
        req.body?.nearSensitiveLocation !== undefined
          ? Boolean(req.body.nearSensitiveLocation)
          : Boolean(existing.near_sensitive_location);

      const allRows = db.prepare('SELECT id, status, latitude, longitude FROM waste_reports').all();
      const nearbyUnresolvedCount = countNearbyUnresolved(existing, allRows, PRIORITY_CONFIG.nearbyRadiusKm);
      const calculated = calculatePriority({
        category: existing.category,
        createdAt: existing.created_at,
        severityLevel,
        nearSensitiveLocation,
        nearbyUnresolvedCount,
      });

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE waste_reports
         SET verification_status = 'verified',
             verified_by = ?,
             verified_at = ?,
             severity_level = ?,
             near_sensitive_location = ?,
             priority_score = ?,
             priority_level = ?,
             priority_factors = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        req.user.id,
        nowIso,
        severityLevel,
        nearSensitiveLocation ? 1 : 0,
        calculated.score,
        calculated.level,
        JSON.stringify(calculated.factors),
        nowIso,
        reportId
      );

      recordStatusHistory(db, {
        reportId,
        fromStatus: existing.status,
        toStatus: existing.status,
        action: 'verified',
        note:
          typeof req.body?.note === 'string' && req.body.note.trim()
            ? req.body.note.trim()
            : `Report verified (rule-based score: ${calculated.score}/100, ${calculated.level}).`,
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Report verified successfully. It is now eligible for collector assignment.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const rejectReport = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (reason.length < 5) {
      throw new AppError(
        'Please provide a rejection reason of at least 5 characters.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      if (!['submitted', 'under_review'].includes(existing.status)) {
        throw new AppError(
          `Cannot reject a report when status is "${existing.status}".`,
          409,
          'INVALID_TRANSITION'
        );
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE waste_reports
         SET status = 'rejected',
             verification_status = 'rejected',
             rejection_reason = ?,
             rejected_by = ?,
             rejected_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(reason, req.user.id, nowIso, nowIso, reportId);

      recordStatusHistory(db, {
        reportId,
        fromStatus: existing.status,
        toStatus: 'rejected',
        action: 'rejected',
        note: reason,
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Report rejected.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const updateReportPriority = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      const severityLevel = req.body?.severityLevel ?? existing.severity_level ?? 'unassessed';
      if (!SEVERITY_LEVELS.includes(severityLevel)) {
        throw new AppError('Invalid severity level.', 400, 'VALIDATION_ERROR');
      }

      const nearSensitiveLocation =
        req.body?.nearSensitiveLocation !== undefined
          ? Boolean(req.body.nearSensitiveLocation)
          : Boolean(existing.near_sensitive_location);

      const allRows = db.prepare('SELECT id, status, latitude, longitude FROM waste_reports').all();
      const nearbyUnresolvedCount = countNearbyUnresolved(existing, allRows, PRIORITY_CONFIG.nearbyRadiusKm);
      const calculated = calculatePriority({
        category: existing.category,
        createdAt: existing.created_at,
        severityLevel,
        nearSensitiveLocation,
        nearbyUnresolvedCount,
      });

      const clearOverride = Boolean(req.body?.clearOverride);
      const nowIso = new Date().toISOString();

      if (clearOverride) {
        db.prepare(
          `UPDATE waste_reports
           SET severity_level = ?,
               near_sensitive_location = ?,
               priority_score = ?,
               priority_level = ?,
               priority_factors = ?,
               priority_override_score = NULL,
               priority_override_level = NULL,
               priority_override_reason = NULL,
               priority_override_by = NULL,
               priority_override_at = NULL,
               updated_at = ?
           WHERE id = ?`
        ).run(
          severityLevel,
          nearSensitiveLocation ? 1 : 0,
          calculated.score,
          calculated.level,
          JSON.stringify(calculated.factors),
          nowIso,
          reportId
        );
      } else {
        db.prepare(
          `UPDATE waste_reports
           SET severity_level = ?,
               near_sensitive_location = ?,
               priority_score = ?,
               priority_level = ?,
               priority_factors = ?,
               updated_at = ?
           WHERE id = ?`
        ).run(
          severityLevel,
          nearSensitiveLocation ? 1 : 0,
          calculated.score,
          calculated.level,
          JSON.stringify(calculated.factors),
          nowIso,
          reportId
        );
      }

      recordStatusHistory(db, {
        reportId,
        fromStatus: existing.status,
        toStatus: existing.status,
        action: 'priority_updated',
        note: `Updated priority factors (severity: ${severityLevel}, sensitive location: ${nearSensitiveLocation ? 'yes' : 'no'}). Calculated score: ${calculated.score}/100 (${calculated.level}).`,
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Priority score recalculated.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const overrideReportPriority = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (reason.length < 5) {
      throw new AppError(
        'Please provide a reason (at least 5 characters) to override the priority.',
        400,
        'VALIDATION_ERROR'
      );
    }

    let overrideLevel =
      typeof req.body?.overrideLevel === 'string' ? req.body.overrideLevel.trim().toLowerCase() : '';
    let overrideScore =
      req.body?.overrideScore !== undefined && req.body?.overrideScore !== '' && req.body?.overrideScore !== null
        ? Number(req.body.overrideScore)
        : null;

    if (overrideScore !== null) {
      if (!Number.isFinite(overrideScore) || overrideScore < 0 || overrideScore > 100) {
        throw new AppError('Override score must be between 0 and 100.', 400, 'VALIDATION_ERROR');
      }
      overrideScore = Math.round(overrideScore);
      if (!overrideLevel) {
        overrideLevel = getPriorityLevelForScore(overrideScore);
      }
    }

    if (!PRIORITY_LEVELS.includes(overrideLevel)) {
      throw new AppError('Please choose a valid priority level (low, medium, high, critical).', 400, 'VALIDATION_ERROR');
    }

    if (overrideScore === null) {
      overrideScore = getDefaultScoreForLevel(overrideLevel);
    }

    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE waste_reports
         SET priority_override_score = ?,
             priority_override_level = ?,
             priority_override_reason = ?,
             priority_override_by = ?,
             priority_override_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(overrideScore, overrideLevel, reason, req.user.id, nowIso, nowIso, reportId);

      recordStatusHistory(db, {
        reportId,
        fromStatus: existing.status,
        toStatus: existing.status,
        action: 'priority_overridden',
        note: `Priority overridden to ${overrideLevel} (${overrideScore}/100). Reason: ${reason}`,
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Priority override saved.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const assignReportCollector = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const collectorId = Number.parseInt(req.body?.collectorId, 10);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (!Number.isInteger(collectorId) || collectorId <= 0) {
      throw new AppError('Please select a valid collector.', 400, 'VALIDATION_ERROR');
    }

    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      if (existing.verification_status !== 'verified') {
        throw new AppError(
          'Reports must be verified by an admin before assigning a collector.',
          409,
          'VERIFICATION_REQUIRED'
        );
      }

      if (!['under_review', 'assigned'].includes(existing.status)) {
        throw new AppError(
          `Cannot assign a collector when report status is "${existing.status}".`,
          409,
          'INVALID_TRANSITION'
        );
      }

      const collector = db
        .prepare(`SELECT id, full_name, email, role, status FROM users WHERE id = ?`)
        .get(collectorId);

      if (!collector || collector.role !== 'collector' || collector.status !== 'active') {
        throw new AppError('Selected user is not an active collector.', 400, 'INVALID_COLLECTOR');
      }

      const isReassignment =
        existing.assigned_collector_id !== null &&
        existing.assigned_collector_id !== undefined &&
        existing.assigned_collector_id !== collectorId;

      if (existing.assigned_collector_id === collectorId) {
        throw new AppError('This collector is already assigned to the report.', 409, 'ALREADY_ASSIGNED');
      }

      if (isReassignment && reason.length < 5) {
        throw new AppError(
          'Please provide a reason (at least 5 characters) when reassigning a report.',
          400,
          'VALIDATION_ERROR'
        );
      }

      const nowIso = new Date().toISOString();

      // End any active previous assignment
      db.prepare(
        `UPDATE report_assignments
         SET is_active = 0, ended_at = ?
         WHERE report_id = ? AND is_active = 1`
      ).run(nowIso, reportId);

      // Insert new active assignment record with unique QR verification reference
      const verificationCode = generateAssignmentCode(reportId);
      db.prepare(
        `INSERT INTO report_assignments (
          report_id, collector_id, assigned_by, reason, verification_code, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?)`
      ).run(reportId, collectorId, req.user.id, reason || null, verificationCode, nowIso);

      db.prepare(
        `UPDATE waste_reports
         SET assigned_collector_id = ?,
             assigned_by = ?,
             assigned_at = ?,
             collection_started_at = NULL,
             recollection_reason = NULL,
             status = 'assigned',
             updated_at = ?
         WHERE id = ?`
      ).run(collectorId, req.user.id, nowIso, nowIso, reportId);

      recordStatusHistory(db, {
        reportId,
        fromStatus: existing.status,
        toStatus: 'assigned',
        action: isReassignment ? 'reassigned' : 'assigned',
        note: isReassignment
          ? `Reassigned to ${collector.full_name}. Reason: ${reason}`
          : `Assigned to ${collector.full_name}.${reason ? ` Note: ${reason}` : ''}`,
        performedBy: req.user.id,
      });

      return isReassignment;
    });

    const wasReassigned = run();

    res.status(200).json({
      message: wasReassigned
        ? 'Report reassigned to collector.'
        : 'Report assigned to collector.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const resolveReport = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      if (existing.status !== 'collected') {
        throw new AppError(
          `Only collected reports can be verified and resolved. Current status is "${existing.status}".`,
          409,
          'INVALID_TRANSITION'
        );
      }

      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE waste_reports
         SET status = 'resolved',
             resolved_at = ?,
             resolved_by = ?,
             resolution_notes = ?,
             recollection_reason = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(nowIso, req.user.id, notes || null, nowIso, reportId);

      db.prepare(
        `UPDATE report_assignments
         SET resolution_decision = 'approved',
             resolution_reason = ?,
             resolved_by = ?,
             resolved_at = ?
         WHERE report_id = ? AND is_active = 1`
      ).run(notes || 'Collection verified and approved.', req.user.id, nowIso, reportId);

      recordStatusHistory(db, {
        reportId,
        fromStatus: 'collected',
        toStatus: 'resolved',
        action: 'resolved',
        note: notes || 'Admin verified collection proof and marked report resolved.',
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Collection approved and report marked as Resolved.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};

export const requestRecollection = async (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (reason.length < 5) {
      throw new AppError(
        'Please provide a reason (at least 5 characters) to request another collection attempt.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const db = getDatabase();

    const run = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM waste_reports WHERE id = ?').get(reportId);
      if (!existing) {
        throw new AppError('Report not found.', 404, 'NOT_FOUND');
      }

      if (existing.status !== 'collected') {
        throw new AppError(
          `Can only request another collection attempt for collected reports. Current status is "${existing.status}".`,
          409,
          'INVALID_TRANSITION'
        );
      }

      const nowIso = new Date().toISOString();

      // Close previous attempt while preserving its proof image and notes in history
      db.prepare(
        `UPDATE report_assignments
         SET resolution_decision = 'recollection_requested',
             resolution_reason = ?,
             resolved_by = ?,
             resolved_at = ?,
             is_active = 0,
             ended_at = ?
         WHERE report_id = ? AND is_active = 1`
      ).run(reason, req.user.id, nowIso, nowIso, reportId);

      // Open a new active assignment attempt for the same collector with a fresh QR reference
      if (existing.assigned_collector_id) {
        const verificationCode = generateAssignmentCode(reportId);
        db.prepare(
          `INSERT INTO report_assignments (
            report_id, collector_id, assigned_by, reason, verification_code, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, 1, ?)`
        ).run(
          reportId,
          existing.assigned_collector_id,
          req.user.id,
          `Recollection requested: ${reason}`,
          verificationCode,
          nowIso
        );
      }

      db.prepare(
        `UPDATE waste_reports
         SET status = 'assigned',
             collection_started_at = NULL,
             collected_at = NULL,
             recollection_reason = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(reason, nowIso, reportId);

      recordStatusHistory(db, {
        reportId,
        fromStatus: 'collected',
        toStatus: 'assigned',
        action: 'recollection_requested',
        note: `Another collection attempt requested. Reason: ${reason}`,
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Another collection attempt has been requested.',
      report: await fetchFullAdminReport(db, reportId),
    });
  } catch (error) {
    next(error);
  }
};
