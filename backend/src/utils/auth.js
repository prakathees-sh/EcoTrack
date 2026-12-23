import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

export const hashPassword = (password) => {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
};

export const verifyPassword = (password, storedHash) => {
  if (!storedHash || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, salt, hashHex] = parts;
  const expectedBuffer = Buffer.from(hashHex, 'hex');
  const actualBuffer = crypto.scryptSync(password, salt, expectedBuffer.length);

  if (expectedBuffer.length !== actualBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, actualBuffer);
};

export const generateSessionToken = () => crypto.randomBytes(32).toString('base64url');

export const hashSessionToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');

export const toPublicUser = (row) => ({
  id: row.id,
  fullName: row.full_name,
  email: row.email,
  role: row.role,
  status: row.status,
  createdAt: row.created_at,
});
