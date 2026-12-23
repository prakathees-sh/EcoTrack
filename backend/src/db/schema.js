/**
 * Initial SQLite schema foundation for EcoTrack (Milestone 0).
 * Defines core entities, relationships, timestamps, and status constraints.
 * Business logic and workflows are intentionally deferred to later milestones.
 */
export const SCHEMA_STATEMENTS = [
  `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'citizen'
      CHECK (role IN ('citizen', 'collector', 'admin')),
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('active', 'inactive', 'suspended')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS facilities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'recycling_center'
      CHECK (type IN ('recycling_center', 'transfer_station', 'compost_hub', 'drop_off_point', 'landfill')),
    address TEXT,
    latitude REAL,
    longitude REAL,
    capacity_kg REAL CHECK (capacity_kg IS NULL OR capacity_kg >= 0),
    accepted_materials TEXT,
    opening_hours TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'operational'
      CHECK (status IN ('operational', 'maintenance', 'closed')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS waste_reports (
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
    collection_started_at TEXT,
    proof_image_path TEXT,
    collection_notes TEXT,
    collected_at TEXT,
    resolved_at TEXT,
    resolved_by INTEGER,
    resolution_notes TEXT,
    recollection_reason TEXT,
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
    FOREIGN KEY (priority_override_by) REFERENCES users (id) ON DELETE SET NULL,
    FOREIGN KEY (resolved_by) REFERENCES users (id) ON DELETE SET NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS report_status_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    action TEXT NOT NULL,
    note TEXT,
    performed_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (report_id) REFERENCES waste_reports (id) ON DELETE CASCADE,
    FOREIGN KEY (performed_by) REFERENCES users (id) ON DELETE RESTRICT
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS report_assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    collector_id INTEGER NOT NULL,
    assigned_by INTEGER NOT NULL,
    reason TEXT,
    verification_code TEXT UNIQUE,
    verified_by_collector_at TEXT,
    collection_started_at TEXT,
    proof_image_path TEXT,
    collection_notes TEXT,
    collected_at TEXT,
    resolution_decision TEXT
      CHECK (resolution_decision IS NULL OR resolution_decision IN ('approved', 'recollection_requested')),
    resolution_reason TEXT,
    resolved_by INTEGER,
    resolved_at TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ended_at TEXT,
    FOREIGN KEY (report_id) REFERENCES waste_reports (id) ON DELETE CASCADE,
    FOREIGN KEY (collector_id) REFERENCES users (id) ON DELETE RESTRICT,
    FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE RESTRICT,
    FOREIGN KEY (resolved_by) REFERENCES users (id) ON DELETE SET NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS collection_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    collector_id INTEGER NOT NULL,
    facility_id INTEGER,
    actual_weight_kg REAL CHECK (actual_weight_kg IS NULL OR actual_weight_kg >= 0),
    verification_code TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'scheduled'
      CHECK (status IN ('scheduled', 'picked_up', 'delivered', 'verified', 'disputed')),
    notes TEXT,
    collected_at TEXT,
    verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (report_id) REFERENCES waste_reports (id) ON DELETE CASCADE,
    FOREIGN KEY (collector_id) REFERENCES users (id) ON DELETE RESTRICT,
    FOREIGN KEY (facility_id) REFERENCES facilities (id) ON DELETE SET NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    related_report_id INTEGER,
    type TEXT NOT NULL DEFAULT 'system'
      CHECK (type IN ('report_update', 'assignment', 'collection', 'system')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'unread'
      CHECK (status IN ('unread', 'read', 'archived')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (related_report_id) REFERENCES waste_reports (id) ON DELETE SET NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  );
  `,
  'CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);',
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);',
  'CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);',
  'CREATE INDEX IF NOT EXISTS idx_facilities_status ON facilities (status);',
  'CREATE INDEX IF NOT EXISTS idx_waste_reports_citizen ON waste_reports (citizen_id);',
  'CREATE INDEX IF NOT EXISTS idx_waste_reports_reporter ON waste_reports (reporter_id);',
  'CREATE INDEX IF NOT EXISTS idx_waste_reports_status ON waste_reports (status);',
  'CREATE INDEX IF NOT EXISTS idx_waste_reports_verification ON waste_reports (verification_status);',
  'CREATE INDEX IF NOT EXISTS idx_waste_reports_priority_level ON waste_reports (priority_level);',
  'CREATE INDEX IF NOT EXISTS idx_waste_reports_assigned_collector ON waste_reports (assigned_collector_id);',
  'CREATE INDEX IF NOT EXISTS idx_report_status_history_report ON report_status_history (report_id);',
  'CREATE INDEX IF NOT EXISTS idx_report_assignments_report ON report_assignments (report_id);',
  'CREATE INDEX IF NOT EXISTS idx_report_assignments_collector_active ON report_assignments (collector_id, is_active);',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_report_assignments_verification_code ON report_assignments (verification_code) WHERE verification_code IS NOT NULL;',
  'CREATE INDEX IF NOT EXISTS idx_collection_records_report ON collection_records (report_id);',
  'CREATE INDEX IF NOT EXISTS idx_collection_records_collector ON collection_records (collector_id);',
  'CREATE INDEX IF NOT EXISTS idx_collection_records_facility ON collection_records (facility_id);',
  'CREATE INDEX IF NOT EXISTS idx_collection_records_status ON collection_records (status);',
  'CREATE INDEX IF NOT EXISTS idx_notifications_user_status ON notifications (user_id, status);',
];

export const EXPECTED_TABLES = [
  'users',
  'sessions',
  'waste_reports',
  'report_status_history',
  'report_assignments',
  'facilities',
  'collection_records',
  'notifications',
];
