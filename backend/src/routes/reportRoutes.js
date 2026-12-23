import { Router } from 'express';
import {
  createReport,
  getMyReports,
  getReportById,
} from '../controllers/reportController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { handleReportImageUpload } from '../middleware/uploadMiddleware.js';

const router = Router();

// Only authenticated citizens can submit reports
router.post('/', requireAuth, requireRole('citizen'), handleReportImageUpload, createReport);

// Citizens retrieve their own reports (newest first)
router.get('/mine', requireAuth, requireRole('citizen'), getMyReports);

// Owner or authorized staff can inspect a single report
router.get('/:id', requireAuth, getReportById);

export default router;
