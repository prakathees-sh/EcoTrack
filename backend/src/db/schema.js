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
    status TEXT NOT NULL DEFAULT 'submitted'
      CHECK (status IN (
        'submitted',
        'under_review',
        'assigned',
        'collected',
        'resolved',
        'pending',
        'in_progress',
        'verified',
        'cancelled'
      )),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (citizen_id) REFERENCES users (id) ON DELETE RESTRICT,
    FOREIGN KEY (reporter_id) REFERENCES users (id) ON DELETE RESTRICT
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
  'facilities',
  'collection_records',
  'notifications',
];
