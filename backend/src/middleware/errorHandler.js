import { env } from '../config/env.js';

export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const notFoundHandler = (req, _res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
};

export const errorHandler = (err, _req, res, _next) => {
  const isMalformedJson =
    err instanceof SyntaxError && err.status === 400 && 'body' in err;

  const statusCode = isMalformedJson ? 400 : err.statusCode || 500;
  const code = isMalformedJson ? 'INVALID_JSON' : err.code || 'INTERNAL_ERROR';
  const message = isMalformedJson
    ? 'Malformed JSON request payload.'
    : statusCode >= 500 && env.isProduction
      ? 'An unexpected server error occurred.'
      : err.message || 'An unexpected server error occurred.';

  if (statusCode >= 500) {
    console.error(`[ERROR] ${code}: ${err.message}`);
  }

  const payload = {
    status: 'error',
    code,
    message,
  };

  if (!env.isProduction && err.stack && statusCode >= 500) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
};
