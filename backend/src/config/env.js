import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

const parsePort = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
};

const parseOrigins = (value) => {
  if (!value || !value.trim()) {
    return ['http://localhost:5173', 'http://127.0.0.1:5173'];
  }
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const resolveBackendPath = (value, defaultRelative) => {
  if (!value || !value.trim()) {
    return path.join(backendRoot, defaultRelative);
  }
  return path.isAbsolute(value) ? value : path.resolve(backendRoot, value);
};

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: parsePort(process.env.PORT, 5000),
  appName: process.env.APP_NAME || 'EcoTrack',
  corsOrigins: parseOrigins(process.env.CORS_ORIGINS),
  dbPath: resolveBackendPath(process.env.DB_PATH, path.join('data', 'ecotrack.db')),
  uploadsDir: resolveBackendPath(process.env.UPLOADS_DIR, 'uploads'),
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'ecotrack_session',
  sessionTtlHours: parsePositiveInt(process.env.SESSION_TTL_HOURS, 24),
});
