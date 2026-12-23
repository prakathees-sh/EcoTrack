import { getDatabase, closeDatabase } from './connection.js';
import { SCHEMA_STATEMENTS, EXPECTED_TABLES } from './schema.js';

export const initializeDatabase = () => {
  const db = getDatabase();

  const applySchema = db.transaction(() => {
    for (const statement of SCHEMA_STATEMENTS) {
      db.exec(statement);
    }
  });

  applySchema();
  return db;
};

export const checkDatabaseHealth = () => {
  try {
    const db = getDatabase();
    const probe = db.prepare('SELECT 1 AS ok').get();
    const journalMode = db.pragma('journal_mode', { simple: true });
    const foreignKeys = db.pragma('foreign_keys', { simple: true });
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
      )
      .all()
      .map((row) => row.name);

    const schemaReady = EXPECTED_TABLES.every((table) => tables.includes(table));

    return {
      status: probe?.ok === 1 ? 'connected' : 'disconnected',
      engine: 'sqlite',
      journalMode: String(journalMode).toUpperCase(),
      foreignKeys: foreignKeys === 1,
      schemaReady,
      tables,
    };
  } catch (error) {
    return {
      status: 'disconnected',
      engine: 'sqlite',
      error: error.message,
    };
  }
};

export { getDatabase, closeDatabase };
