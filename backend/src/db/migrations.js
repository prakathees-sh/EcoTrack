/**
 * Non-destructive migrations for EcoTrack SQLite database.
 * Ensures existing M0/M1 databases gain M2 waste_reports columns and constraints
 * without losing any existing rows.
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
  const supportsM2Status = tableSql.includes("'submitted'");
  const supportsM2Category = tableSql.includes("'Plastic Waste'");

  if (hasCitizenId && hasImagePath && supportsM2Status && supportsM2Category) {
    return;
  }

  const foreignKeysWereOn = db.pragma('foreign_keys', { simple: true }) === 1;
  db.pragma('foreign_keys = OFF');

  try {
    const migrate = db.transaction(() => {
      db.exec(`
        CREATE TABLE waste_reports_m2 (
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
      `);

      const citizenExpr = hasCitizenId ? 'COALESCE(citizen_id, reporter_id)' : 'reporter_id';
      const imageExpr = hasImagePath ? "COALESCE(image_path, photo_url, '')" : "COALESCE(photo_url, '')";

      db.exec(`
        INSERT INTO waste_reports_m2 (
          id, citizen_id, reporter_id, category, title, description, address,
          latitude, longitude, image_path, photo_url, estimated_weight_kg,
          priority, status, created_at, updated_at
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
          CASE WHEN status = 'pending' THEN 'submitted' ELSE status END,
          created_at,
          updated_at
        FROM waste_reports;
      `);

      db.exec('DROP TABLE waste_reports;');
      db.exec('ALTER TABLE waste_reports_m2 RENAME TO waste_reports;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_waste_reports_citizen ON waste_reports (citizen_id);');
      db.exec('CREATE INDEX IF NOT EXISTS idx_waste_reports_reporter ON waste_reports (reporter_id);');
      db.exec('CREATE INDEX IF NOT EXISTS idx_waste_reports_status ON waste_reports (status);');
    });

    migrate();
  } finally {
    if (foreignKeysWereOn) {
      db.pragma('foreign_keys = ON');
    }
  }
};
