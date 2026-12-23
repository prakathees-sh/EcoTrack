import crypto from 'node:crypto';
import { calculatePriority } from '../utils/priorityEngine.js';

const addColumnIfMissing = (db, tableName, existingCols, colName, colDef) => {
  if (!existingCols.has(colName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef};`);
    existingCols.add(colName);
  }
};

export const migrateM4Columns = (db) => {
  // Extend waste_reports with M4 collection & resolution columns
  const reportInfo = db.prepare('PRAGMA table_info(waste_reports)').all();
  if (reportInfo.length > 0) {
    const reportCols = new Set(reportInfo.map((c) => c.name));
    addColumnIfMissing(db, 'waste_reports', reportCols, 'collection_started_at', 'TEXT');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'proof_image_path', 'TEXT');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'collection_notes', 'TEXT');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'collected_at', 'TEXT');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'resolved_at', 'TEXT');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'resolved_by', 'INTEGER');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'resolution_notes', 'TEXT');
    addColumnIfMissing(db, 'waste_reports', reportCols, 'recollection_reason', 'TEXT');
  }

  // Extend report_assignments with M4 QR verification, collection proof & resolution columns
  const assignInfo = db.prepare('PRAGMA table_info(report_assignments)').all();
  if (assignInfo.length > 0) {
    const assignCols = new Set(assignInfo.map((c) => c.name));
    addColumnIfMissing(db, 'report_assignments', assignCols, 'verification_code', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'verified_by_collector_at', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'collection_started_at', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'proof_image_path', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'collection_notes', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'collected_at', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'resolution_decision', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'resolution_reason', 'TEXT');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'resolved_by', 'INTEGER');
    addColumnIfMissing(db, 'report_assignments', assignCols, 'resolved_at', 'TEXT');

    // Backfill unique verification_code for any existing assignments missing one
    const missingCodes = db
      .prepare(
        `SELECT id, report_id FROM report_assignments WHERE verification_code IS NULL OR verification_code = ''`
      )
      .all();

    if (missingCodes.length > 0) {
      const updateCode = db.prepare(
        `UPDATE report_assignments SET verification_code = ? WHERE id = ?`
      );
      const backfill = db.transaction(() => {
        for (const row of missingCodes) {
          const code = `ECO-${row.report_id}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
          updateCode.run(code, row.id);
        }
      });
      backfill();
    }
  }
};

export const migrateFacilitiesColumns = (db) => {
  const tableInfo = db.prepare('PRAGMA table_info(facilities)').all();
  if (tableInfo.length === 0) return;

  const cols = new Set(tableInfo.map((c) => c.name));
  addColumnIfMissing(db, 'facilities', cols, 'accepted_materials', 'TEXT');
  addColumnIfMissing(db, 'facilities', cols, 'opening_hours', 'TEXT');
  addColumnIfMissing(db, 'facilities', cols, 'is_demo', 'INTEGER NOT NULL DEFAULT 0');
};

/**
 * Non-destructive migrations for EcoTrack SQLite database.
 * Ensures existing M0/M1/M2 databases gain M2 and M3 waste_reports columns
 * and constraints without losing any existing rows.
 */
export const migrateWasteReportsTable = (db) => {
  const tableInfo = db.prepare('PRAGMA table_info(waste_reports)').all();
  if (tableInfo.length === 0) {
    return;
  }

  const columnNames = new Set(tableInfo.map((col) => col.name));
  const tableRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'waste_reports'`)
    .get();
  const tableSql = tableRow?.sql || '';

  const hasCitizenId = columnNames.has('citizen_id');
  const hasImagePath = columnNames.has('image_path');
  const hasVerificationStatus = columnNames.has('verification_status');
  const hasPriorityScore = columnNames.has('priority_score');
  const hasAssignedCollectorId = columnNames.has('assigned_collector_id');
  const supportsM2Status = tableSql.includes("'submitted'");
  const supportsM2Category = tableSql.includes("'Plastic Waste'");
  const supportsM3Rejected = tableSql.includes("'rejected'");

  if (
    !hasCitizenId ||
    !hasImagePath ||
    !hasVerificationStatus ||
    !hasPriorityScore ||
    !hasAssignedCollectorId ||
    !supportsM2Status ||
    !supportsM2Category ||
    !supportsM3Rejected
  ) {
    const foreignKeysWereOn = db.pragma('foreign_keys', { simple: true }) === 1;
    db.pragma('foreign_keys = OFF');

    try {
      const migrate = db.transaction(() => {
        db.exec(`
          CREATE TABLE waste_reports_m3 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            citizen_id INTEGER NOT NULL,
            reporter_id INTEGER,
            category TEXT NOT NULL
              CHECK (category IN (
                'Plastic Waste',
                'Organic Waste',
                'Electronic Waste',
                'Construction Waste',
                'Hazardous Waste',
                'Mixed Waste',
                'Other',
                'organic',
                'recyclable',
                'hazardous',
                'e_waste',
                'general',
                'bulk'
              )),
            title TEXT,
            description TEXT NOT NULL,
            address TEXT,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            image_path TEXT NOT NULL,
            photo_url TEXT,
            estimated_weight_kg REAL CHECK (estimated_weight_kg IS NULL OR estimated_weight_kg >= 0),
            priority TEXT NOT NULL DEFAULT 'normal'
              CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
            priority_score INTEGER NOT NULL DEFAULT 0,
            priority_level TEXT NOT NULL DEFAULT 'low'
              CHECK (priority_level IN ('low', 'medium', 'high', 'critical')),
            priority_factors TEXT,
            severity_level TEXT NOT NULL DEFAULT 'unassessed'
              CHECK (severity_level IN ('unassessed', 'low', 'moderate', 'high', 'severe')),
            near_sensitive_location INTEGER NOT NULL DEFAULT 0
              CHECK (near_sensitive_location IN (0, 1)),
            priority_override_score INTEGER,
            priority_override_level TEXT
              CHECK (priority_override_level IS NULL OR priority_override_level IN ('low', 'medium', 'high', 'critical')),
            priority_override_reason TEXT,
            priority_override_by INTEGER,
            priority_override_at TEXT,
            verification_status TEXT NOT NULL DEFAULT 'pending'
              CHECK (verification_status IN ('pending', 'verified', 'rejected')),
            verified_by INTEGER,
            verified_at TEXT,
            rejection_reason TEXT,
            rejected_by INTEGER,
            rejected_at TEXT,
            assigned_collector_id INTEGER,
            assigned_by INTEGER,
            assigned_at TEXT,
            status TEXT NOT NULL DEFAULT 'submitted'
              CHECK (status IN (
                'submitted',
                'under_review',
                'assigned',
                'collected',
                'resolved',
                'rejected',
                'pending',
                'in_progress',
                'verified',
                'cancelled'
              )),
            created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
            updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
            FOREIGN KEY (citizen_id) REFERENCES users (id) ON DELETE RESTRICT,
            FOREIGN KEY (reporter_id) REFERENCES users (id) ON DELETE RESTRICT,
            FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE SET NULL,
            FOREIGN KEY (rejected_by) REFERENCES users (id) ON DELETE SET NULL,
            FOREIGN KEY (assigned_collector_id) REFERENCES users (id) ON DELETE SET NULL,
            FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL,
            FOREIGN KEY (priority_override_by) REFERENCES users (id) ON DELETE SET NULL
          );
        `);

        const citizenExpr = hasCitizenId ? 'COALESCE(citizen_id, reporter_id)' : 'reporter_id';
        const imageExpr = hasImagePath ? "COALESCE(image_path, photo_url, '')" : "COALESCE(photo_url, '')";
        const colOr = (name, fallback) => (columnNames.has(name) ? name : fallback);

        db.exec(`
          INSERT INTO waste_reports_m3 (
            id, citizen_id, reporter_id, category, title, description, address,
            latitude, longitude, image_path, photo_url, estimated_weight_kg,
            priority, priority_score, priority_level, priority_factors,
            severity_level, near_sensitive_location,
            priority_override_score, priority_override_level, priority_override_reason,
            priority_override_by, priority_override_at,
            verification_status, verified_by, verified_at,
            rejection_reason, rejected_by, rejected_at,
            assigned_collector_id, assigned_by, assigned_at,
            status, created_at, updated_at
          )
          SELECT
            id,
            ${citizenExpr},
            reporter_id,
            category,
            title,
            COALESCE(description, title, ''),
            address,
            COALESCE(latitude, 0),
            COALESCE(longitude, 0),
            ${imageExpr},
            photo_url,
            estimated_weight_kg,
            priority,
            ${colOr('priority_score', '0')},
            ${colOr('priority_level', "'low'")},
            ${colOr('priority_factors', 'NULL')},
            ${colOr('severity_level', "'unassessed'")},
            ${colOr('near_sensitive_location', '0')},
            ${colOr('priority_override_score', 'NULL')},
            ${colOr('priority_override_level', 'NULL')},
            ${colOr('priority_override_reason', 'NULL')},
            ${colOr('priority_override_by', 'NULL')},
            ${colOr('priority_override_at', 'NULL')},
            ${colOr('verification_status', "'pending'")},
            ${colOr('verified_by', 'NULL')},
            ${colOr('verified_at', 'NULL')},
            ${colOr('rejection_reason', 'NULL')},
            ${colOr('rejected_by', 'NULL')},
            ${colOr('rejected_at', 'NULL')},
            ${colOr('assigned_collector_id', 'NULL')},
            ${colOr('assigned_by', 'NULL')},
            ${colOr('assigned_at', 'NULL')},
            CASE WHEN status = 'pending' THEN 'submitted' ELSE status END,
            created_at,
            updated_at
          FROM waste_reports;
        `);

        db.exec('DROP TABLE waste_reports;');
        db.exec('ALTER TABLE waste_reports_m3 RENAME TO waste_reports;');
      });

      migrate();
    } finally {
      if (foreignKeysWereOn) {
        db.pragma('foreign_keys = ON');
      }
    }
  }

  // Backfill rule-based priority scores for any existing rows missing priority_factors
  const rowsNeedingPriority = db
    .prepare(
      `SELECT id, category, created_at, severity_level, near_sensitive_location
       FROM waste_reports
       WHERE priority_factors IS NULL OR priority_factors = ''`
    )
    .all();

  if (rowsNeedingPriority.length > 0) {
    const updatePriority = db.prepare(
      `UPDATE waste_reports
       SET priority_score = ?, priority_level = ?, priority_factors = ?
       WHERE id = ?`
    );

    const backfill = db.transaction(() => {
      for (const row of rowsNeedingPriority) {
        const result = calculatePriority({
          category: row.category,
          createdAt: row.created_at,
          severityLevel: row.severity_level || 'unassessed',
          nearSensitiveLocation: Boolean(row.near_sensitive_location),
        });
        updatePriority.run(result.score, result.level, JSON.stringify(result.factors), row.id);
      }
    });

    backfill();
  }

  // Backfill initial 'submitted' status history entries for any existing reports lacking history
  const hasHistoryTable = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'report_status_history'`)
    .get();

  if (hasHistoryTable) {
    const rowsWithoutHistory = db
      .prepare(
        `SELECT r.id, r.citizen_id, r.status, r.created_at
         FROM waste_reports r
         WHERE NOT EXISTS (
           SELECT 1 FROM report_status_history h WHERE h.report_id = r.id
         )`
      )
      .all();

    if (rowsWithoutHistory.length > 0) {
      const insertHistory = db.prepare(
        `INSERT INTO report_status_history (report_id, from_status, to_status, action, note, performed_by, created_at)
         VALUES (?, NULL, ?, 'submitted', 'Initial report submission recorded.', ?, ?)`
      );

      const backfillHistory = db.transaction(() => {
        for (const row of rowsWithoutHistory) {
          insertHistory.run(row.id, row.status || 'submitted', row.citizen_id, row.created_at);
        }
      });

      backfillHistory();
    }
  }
};
