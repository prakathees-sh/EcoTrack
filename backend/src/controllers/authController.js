import { env } from '../config/env.js';
import { getDatabase } from '../db/index.js';
import { extractSessionToken } from '../middleware/authMiddleware.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  toPublicUser,
  verifyPassword,
} from '../utils/auth.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

const createSession = (userId) => {
  const db = getDatabase();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(
    Date.now() + env.sessionTtlHours * 60 * 60 * 1000
  ).toISOString();

  db.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)`
  ).run(userId, tokenHash, expiresAt);

  return { token, expiresAt };
};

const setSessionCookie = (res, token, expiresAt) => {
  res.cookie(env.sessionCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    expires: new Date(expiresAt),
    path: '/',
  });
};

const clearSessionCookie = (res) => {
  res.clearCookie(env.sessionCookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/',
  });
};

export const registerCitizen = (req, res, next) => {
  try {
    const rawName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawName || rawName.length < 2) {
      throw new AppError('Please enter your full name (at least 2 characters).', 400, 'VALIDATION_ERROR');
    }

    if (!EMAIL_PATTERN.test(rawEmail)) {
      throw new AppError('Please enter a valid email address.', 400, 'VALIDATION_ERROR');
    }

    if (rawPassword.length < MIN_PASSWORD_LENGTH) {
      throw new AppError(
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const db = getDatabase();
    const existing = db
      .prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE')
      .get(rawEmail);

    if (existing) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_TAKEN');
    }

    const passwordHash = hashPassword(rawPassword);

    // Public registration is strictly restricted to citizen accounts
    const result = db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, status)
         VALUES (?, ?, ?, 'citizen', 'active')`
      )
      .run(rawName, rawEmail, passwordHash);

    const createdUser = db
      .prepare(
        'SELECT id, full_name, email, role, status, created_at FROM users WHERE id = ?'
      )
      .get(result.lastInsertRowid);

    const { token, expiresAt } = createSession(createdUser.id);
    setSessionCookie(res, token, expiresAt);

    res.status(201).json({
      message: 'Account created successfully.',
      user: toPublicUser(createdUser),
    });
  } catch (error) {
    next(error);
  }
};

export const login = (req, res, next) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawEmail || !rawPassword) {
      throw new AppError('Please enter both your email and password.', 400, 'VALIDATION_ERROR');
    }

    const db = getDatabase();
    const user = db
      .prepare(
        `SELECT id, full_name, email, password_hash, role, status, created_at
         FROM users
         WHERE email = ? COLLATE NOCASE`
      )
      .get(rawEmail);

    if (!user || !verifyPassword(rawPassword, user.password_hash)) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    if (user.status !== 'active') {
      throw new AppError(
        'This account is currently inactive. Please contact an administrator.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    const { token, expiresAt } = createSession(user.id);
    setSessionCookie(res, token, expiresAt);

    res.status(200).json({
      message: 'Signed in successfully.',
      user: toPublicUser(user),
    });
  } catch (error) {
    next(error);
  }
};

export const logout = (req, res, next) => {
  try {
    const token = extractSessionToken(req);
    if (token) {
      const db = getDatabase();
      const tokenHash = hashSessionToken(token);
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }

    clearSessionCookie(res);
    res.status(200).json({ message: 'Signed out successfully.' });
  } catch (error) {
    next(error);
  }
};

export const getMe = (req, res) => {
  res.status(200).json({ user: req.user });
};
