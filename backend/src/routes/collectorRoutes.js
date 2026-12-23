import { Router } from 'express';
import { getCollectorAssignments } from '../controllers/collectorController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

router.use(requireAuth, requireRole('collector'));

router.get('/assignments', getCollectorAssignments);

export default router;
