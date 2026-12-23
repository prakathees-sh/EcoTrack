import app from './app.js';
import { env } from './config/env.js';
import { closeDatabase, initializeDatabase } from './db/index.js';

let server;

const startServer = () => {
  initializeDatabase();

  server = app.listen(env.port, () => {
    console.log(`${env.appName} API listening on http://localhost:${env.port} (${env.nodeEnv})`);
  });
};

const shutdown = (signal) => {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);

  if (server) {
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
  } else {
    closeDatabase();
    process.exit(0);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
