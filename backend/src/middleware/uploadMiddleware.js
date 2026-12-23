import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

export const REPORT_UPLOADS_DIR = path.join(env.uploadsDir, 'reports');
export const PROOF_UPLOADS_DIR = path.join(env.uploadsDir, 'proofs');
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const ensureUploadDir = () => {
  fs.mkdirSync(REPORT_UPLOADS_DIR, { recursive: true });
};

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      ensureUploadDir();
      cb(null, REPORT_UPLOADS_DIR);
    } catch (error) {
      cb(error);
    }
  },
  filename(_req, file, cb) {
    const extension = ALLOWED_MIME_TYPES.get(file.mimetype) || '.jpg';
    cb(null, `report-${crypto.randomUUID()}${extension}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(file.mimetype) || (ext && !ALLOWED_EXTENSIONS.has(ext))) {
    return cb(
      new AppError('Please upload a JPG, PNG, or WebP image file.', 400, 'INVALID_IMAGE_TYPE')
    );
  }
  return cb(null, true);
};

const uploadSingle = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
  },
}).single('image');

export const handleReportImageUpload = (req, res, next) => {
  uploadSingle(req, res, (err) => {
    if (!err) {
      return next();
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError('Image must be 5 MB or smaller.', 400, 'IMAGE_TOO_LARGE')
        );
      }
      return next(new AppError(err.message, 400, 'UPLOAD_ERROR'));
    }

    return next(err);
  });
};

const proofStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      fs.mkdirSync(PROOF_UPLOADS_DIR, { recursive: true });
      cb(null, PROOF_UPLOADS_DIR);
    } catch (error) {
      cb(error);
    }
  },
  filename(_req, file, cb) {
    const extension = ALLOWED_MIME_TYPES.get(file.mimetype) || '.jpg';
    cb(null, `proof-${crypto.randomUUID()}${extension}`);
  },
});

const uploadProofSingle = multer({
  storage: proofStorage,
  fileFilter,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
  },
}).single('proofImage');

export const handleProofImageUpload = (req, res, next) => {
  uploadProofSingle(req, res, (err) => {
    if (!err) {
      return next();
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError('Proof image must be 5 MB or smaller.', 400, 'IMAGE_TOO_LARGE')
        );
      }
      return next(new AppError(err.message, 400, 'UPLOAD_ERROR'));
    }

    return next(err);
  });
};

export const removeUploadedFileQuietly = (filePath) => {
  if (!filePath) return;
  fs.unlink(filePath, () => {});
};
