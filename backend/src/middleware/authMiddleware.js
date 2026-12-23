import { env } from '../config/env.js';
import { getDatabase } from '../db/index.js';
import { hashSessionToken, toPublicUser } from '../utils/auth.js';
import { AppError } from './errorHandler.js';

export const parseCookies = (cookieHeader) => {
  const cookies = {};
  if (!cookieHeader) {
    return cookies;
  }

  for (const part of cookieHeader.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex === -1) continue;
    const key = part.slice(0, separatorIndex).trim();
    const rawValue = part.slice(separatorIndex + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
};

export const extractSessionToken = (req) => {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[env.sessionCookieName]) {
    return cookies[env.sessionCookieName];
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim() || null;
  }

  return null;
};

export const requireAuth = (req, _res, next) => {
  const token = extractSessionToken(req);
  if (!token) {
    return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
  }

  const db = getDatabase();
  const tokenHash = hashSessionToken(token);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.role, u.status, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, nowIso);

  if (!row || row.status !== 'active') {
    return next(new AppError('Session is invalid or has expired.', 401, 'INVALID_SESSION'));
  }

  req.user = toPublicUser(row);
  req.sessionTokenHash = tokenHash;
  return next();
};

export const requireRole = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
  }
  if (!allowedRoles.includes(req.user.role)) {
    return next(new AppError('You do not have permission to access this resource.', 403, 'FORBIDDEN'));
  }
  return next();
};
