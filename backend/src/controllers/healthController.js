import { env } from '../config/env.js';
import { checkDatabaseHealth } from '../db/index.js';

export const getHealth = (_req, res) => {
  const database = checkDatabaseHealth();
  const isHealthy = database.status === 'connected';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    application: env.appName,
    milestone: 'M0',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database: {
      status: database.status,
      engine: database.engine,
      journalMode: database.journalMode ?? null,
      foreignKeys: database.foreignKeys ?? false,
      schemaReady: database.schemaReady ?? false,
      tableCount: database.tables?.length ?? 0,
    },
  });
};
