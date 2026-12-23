import crypto from 'node:crypto';
import QRCode from 'qrcode';

export const generateAssignmentCode = (reportId) =>
  `ECO-${reportId}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

export const generateQrDataUrl = async (code) => {
  if (!code) return null;
  return QRCode.toDataURL(code, {
    width: 240,
    margin: 2,
    color: {
      dark: '#123c2d',
      light: '#ffffff',
    },
  });
};

export const safeCompareCodes = (provided, expected) => {
  if (typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const a = Buffer.from(provided.trim().toUpperCase(), 'utf8');
  const b = Buffer.from(expected.trim().toUpperCase(), 'utf8');
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
};
