import { getDatabase } from '../db/index.js';
import { AppError } from '../middleware/errorHandler.js';
import { removeUploadedFileQuietly } from '../middleware/uploadMiddleware.js';
import { getEffectivePriority } from '../utils/priorityEngine.js';
import { safeCompareCodes } from '../utils/qrCode.js';

const parseReportId = (raw) => {
  const reportId = Number.parseInt(raw, 10);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    throw new AppError('Invalid report ID.', 400, 'VALIDATION_ERROR');
  }
  return reportId;
};

const recordStatusHistory = (db, { reportId, fromStatus, toStatus, action, note, performedBy }) => {
  db.prepare(
    `INSERT INTO report_status_history (
      report_id, from_status, to_status, action, note, performed_by
    ) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(reportId, fromStatus, toStatus, action, note || null, performedBy);
};

const TASK_SELECT = `
  SELECT
    r.id,
    r.category,
    r.description,
    r.latitude,
    r.longitude,
    r.image_path,
    r.status,
    r.verification_status,
    r.priority_score,
    r.priority_level,
    r.priority_factors,
    r.priority_override_score,
    r.priority_override_level,
    r.priority_override_reason,
    r.assigned_collector_id,
    r.assigned_at,
    r.collection_started_at,
    r.proof_image_path,
    r.collection_notes,
    r.collected_at,
    r.resolved_at,
    r.recollection_reason,
    r.created_at,
    r.updated_at,
    assigner.full_name AS assigned_by_name,
    a.id AS active_assignment_id,
    a.verified_by_collector_at AS assignment_verified_at,
    a.collection_started_at AS assignment_started_at,
    a.collected_at AS assignment_collected_at,
    a.proof_image_path AS assignment_proof_path,
    a.collection_notes AS assignment_notes
  FROM waste_reports r
  LEFT JOIN users assigner ON assigner.id = r.assigned_by
  LEFT JOIN report_assignments a
    ON a.report_id = r.id AND a.collector_id = r.assigned_collector_id AND a.is_active = 1
`;

const mapTask = (row) => {
  const priority = getEffectivePriority(row);
  return {
    id: row.id,
    category: row.category,
    description: row.description,
    latitude: row.latitude,
    longitude: row.longitude,
    imagePath: row.image_path,
    status: row.status,
    verificationStatus: row.verification_status,
    priorityScore: priority.score,
    priorityLevel: priority.level,
    assignedAt: row.assigned_at,
    assignedByName: row.assigned_by_name || 'Admin',
    assignmentVerifiedAt: row.assignment_verified_at || null,
    collectionStartedAt: row.assignment_started_at || row.collection_started_at || null,
    collectedAt: row.assignment_collected_at || row.collected_at || null,
    proofImagePath: row.assignment_proof_path || row.proof_image_path || null,
    collectionNotes: row.assignment_notes || row.collection_notes || null,
    resolvedAt: row.resolved_at || null,
    recollectionReason: row.recollection_reason || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const requireOwnedTaskRow = (db, reportId, collectorId) => {
  const row = db.prepare(`${TASK_SELECT} WHERE r.id = ?`).get(reportId);
  if (!row) {
    throw new AppError('Task not found.', 404, 'NOT_FOUND');
  }
  if (row.assigned_collector_id !== collectorId) {
    throw new AppError('You do not have permission to access this task.', 403, 'FORBIDDEN');
  }
  return row;
};

const fetchCollectorTaskDetail = (db, reportId, collectorId) => {
  const row = requireOwnedTaskRow(db, reportId, collectorId);
  const statusHistory = db
    .prepare(
      `SELECT id, from_status, to_status, action, note, created_at
       FROM report_status_history
       WHERE report_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(reportId)
    .map((h) => ({
      id: h.id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      action: h.action,
      note: h.note,
      createdAt: h.created_at,
    }));

  return {
    ...mapTask(row),
    statusHistory,
  };
};

export const getCollectorDashboard = (req, res, next) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`${TASK_SELECT} WHERE r.assigned_collector_id = ? ORDER BY r.assigned_at DESC, r.id DESC`)
      .all(req.user.id);

    const tasks = rows
      .map(mapTask)
      .sort((a, b) => b.priorityScore - a.priorityScore || b.id - a.id);

    const summary = {
      assignedTasks: tasks.filter((t) => t.status === 'assigned').length,
      activeCollections: tasks.filter(
        (t) => t.status === 'assigned' && Boolean(t.collectionStartedAt)
      ).length,
      awaitingAdminVerification: tasks.filter((t) => t.status === 'collected').length,
      completedCollections: tasks.filter(
        (t) => t.status === 'collected' || t.status === 'resolved'
      ).length,
      totalAssigned: tasks.length,
    };

    const recentAssignments = [...tasks]
      .sort((a, b) => (b.assignedAt || '').localeCompare(a.assignedAt || '') || b.id - a.id)
      .slice(0, 6);

    res.status(200).json({
      summary,
      tasks,
      recentAssignments,
    });
  } catch (error) {
    next(error);
  }
};

export const getCollectorAssignments = (req, res, next) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(`${TASK_SELECT} WHERE r.assigned_collector_id = ? ORDER BY r.assigned_at DESC, r.id DESC`)
      .all(req.user.id);

    const assignments = rows
      .map(mapTask)
      .sort((a, b) => b.priorityScore - a.priorityScore || b.id - a.id);

    res.status(200).json({ assignments });
  } catch (error) {
    next(error);
  }
};

export const getCollectorTaskById = (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const db = getDatabase();
    const task = fetchCollectorTaskDetail(db, reportId, req.user.id);
    res.status(200).json({ task });
  } catch (error) {
    next(error);
  }
};

export const verifyAssignmentReference = (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';

    if (!reference) {
      throw new AppError('Please enter or scan the assignment reference code.', 400, 'VALIDATION_ERROR');
    }

    const db = getDatabase();
    const row = requireOwnedTaskRow(db, reportId, req.user.id);

    if (row.status !== 'assigned') {
      throw new AppError(
        `Cannot verify assignment reference when task status is "${row.status}".`,
        409,
        'INVALID_TRANSITION'
      );
    }

    const activeAssignment = db
      .prepare(
        `SELECT id, verification_code, verified_by_collector_at
         FROM report_assignments
         WHERE report_id = ? AND collector_id = ? AND is_active = 1
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(reportId, req.user.id);

    if (!activeAssignment || !activeAssignment.verification_code) {
      throw new AppError('No active assignment reference found for this task.', 404, 'NOT_FOUND');
    }

    if (!safeCompareCodes(reference, activeAssignment.verification_code)) {
      throw new AppError(
        'Invalid or mismatched assignment reference code for this task.',
        400,
        'INVALID_REFERENCE'
      );
    }

    if (!activeAssignment.verified_by_collector_at) {
      const nowIso = new Date().toISOString();
      db.transaction(() => {
        db.prepare(
          `UPDATE report_assignments SET verified_by_collector_at = ? WHERE id = ?`
        ).run(nowIso, activeAssignment.id);

        recordStatusHistory(db, {
          reportId,
          fromStatus: 'assigned',
          toStatus: 'assigned',
          action: 'assignment_verified',
          note: 'Collector verified the assignment reference code.',
          performedBy: req.user.id,
        });
      })();
    }

    res.status(200).json({
      message: 'Assignment reference verified.',
      task: fetchCollectorTaskDetail(db, reportId, req.user.id),
    });
  } catch (error) {
    next(error);
  }
};

export const startCollection = (req, res, next) => {
  try {
    const reportId = parseReportId(req.params.id);
    const db = getDatabase();

    const run = db.transaction(() => {
      const row = requireOwnedTaskRow(db, reportId, req.user.id);

      if (row.status !== 'assigned') {
        throw new AppError(
          `Cannot start collection when task status is "${row.status}".`,
          409,
          'INVALID_TRANSITION'
        );
      }

      if (row.assignment_started_at || row.collection_started_at) {
        throw new AppError('Collection has already been started for this task.', 409, 'ALREADY_STARTED');
      }

      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE waste_reports SET collection_started_at = ?, updated_at = ? WHERE id = ?`
      ).run(nowIso, nowIso, reportId);

      db.prepare(
        `UPDATE report_assignments
         SET collection_started_at = ?
         WHERE report_id = ? AND collector_id = ? AND is_active = 1`
      ).run(nowIso, reportId, req.user.id);

      recordStatusHistory(db, {
        reportId,
        fromStatus: 'assigned',
        toStatus: 'assigned',
        action: 'collection_started',
        note: 'Collector started collection.',
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Collection started. Upload an after-collection photo when finished.',
      task: fetchCollectorTaskDetail(db, reportId, req.user.id),
    });
  } catch (error) {
    next(error);
  }
};

export const submitCollectionProof = (req, res, next) => {
  const uploadedFilePath = req.file?.path;

  try {
    const reportId = parseReportId(req.params.id);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (notes.length > 1000) {
      throw new AppError('Collection notes must be 1,000 characters or fewer.', 400, 'VALIDATION_ERROR');
    }

    const db = getDatabase();
    const row = requireOwnedTaskRow(db, reportId, req.user.id);

    if (row.status !== 'assigned') {
      throw new AppError(
        `Cannot submit collection proof when task status is "${row.status}".`,
        409,
        'INVALID_TRANSITION'
      );
    }

    if (!row.assignment_started_at && !row.collection_started_at) {
      throw new AppError(
        'Please start collection before submitting collection proof.',
        409,
        'COLLECTION_NOT_STARTED'
      );
    }

    if (!req.file) {
      throw new AppError(
        'An after-collection photograph is required before marking this task Collected.',
        400,
        'PROOF_REQUIRED'
      );
    }

    const proofImagePath = `/uploads/proofs/${req.file.filename}`;
    const nowIso = new Date().toISOString();

    const run = db.transaction(() => {
      db.prepare(
        `UPDATE waste_reports
         SET status = 'collected',
             proof_image_path = ?,
             collection_notes = ?,
             collected_at = ?,
             recollection_reason = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(proofImagePath, notes || null, nowIso, nowIso, reportId);

      db.prepare(
        `UPDATE report_assignments
         SET proof_image_path = ?,
             collection_notes = ?,
             collected_at = ?
         WHERE report_id = ? AND collector_id = ? AND is_active = 1`
      ).run(proofImagePath, notes || null, nowIso, reportId, req.user.id);

      recordStatusHistory(db, {
        reportId,
        fromStatus: 'assigned',
        toStatus: 'collected',
        action: 'collected',
        note: notes ? `Collection proof submitted. Notes: ${notes}` : 'Collection proof submitted. Awaiting admin verification.',
        performedBy: req.user.id,
      });
    });

    run();

    res.status(200).json({
      message: 'Collection proof submitted. Report is now marked Collected and awaiting admin verification.',
      task: fetchCollectorTaskDetail(db, reportId, req.user.id),
    });
  } catch (error) {
    removeUploadedFileQuietly(uploadedFilePath);
    next(error);
  }
};
