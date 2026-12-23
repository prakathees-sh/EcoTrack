import { Router } from 'express';
import {
  getCollectorAssignments,
  getCollectorDashboard,
  getCollectorTaskById,
  startCollection,
  submitCollectionProof,
  verifyAssignmentReference,
} from '../controllers/collectorController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { handleProofImageUpload } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(requireAuth, requireRole('collector'));

router.get('/dashboard', getCollectorDashboard);
router.get('/assignments', getCollectorAssignments);
router.get('/tasks/:id', getCollectorTaskById);
router.post('/tasks/:id/verify-reference', verifyAssignmentReference);
router.post('/tasks/:id/start', startCollection);
router.post('/tasks/:id/collect', handleProofImageUpload, submitCollectionProof);

export default router;
