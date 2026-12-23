import { Router } from 'express';
import {
  assignReportCollector,
  getAdminAnalytics,
  getAdminDashboard,
  getAdminReportById,
  listAdminReports,
  listCollectors,
  overrideReportPriority,
  rejectReport,
  requestRecollection,
  resolveReport,
  startReportReview,
  updateReportPriority,
  verifyReport,
} from '../controllers/adminController.js';
import {
  createFacility,
  deactivateFacility,
  listAdminFacilities,
  updateFacility,
} from '../controllers/facilityController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

// All admin routes require an authenticated admin account
router.use(requireAuth, requireRole('admin'));

router.get('/dashboard', getAdminDashboard);
router.get('/analytics', getAdminAnalytics);
router.get('/collectors', listCollectors);
router.get('/reports', listAdminReports);
router.get('/reports/:id', getAdminReportById);
router.post('/reports/:id/review', startReportReview);
router.post('/reports/:id/verify', verifyReport);
router.post('/reports/:id/reject', rejectReport);
router.patch('/reports/:id/priority', updateReportPriority);
router.post('/reports/:id/priority/override', overrideReportPriority);
router.post('/reports/:id/assign', assignReportCollector);
router.post('/reports/:id/resolve', resolveReport);
router.post('/reports/:id/request-recollection', requestRecollection);

// Admin Drop-off Sites management
router.get('/facilities', listAdminFacilities);
router.post('/facilities', createFacility);
router.patch('/facilities/:id', updateFacility);
router.post('/facilities/:id/deactivate', deactivateFacility);

export default router;
