import { Router } from 'express';
import { listPublicFacilities } from '../controllers/facilityController.js';

const router = Router();

router.get('/', listPublicFacilities);

export default router;
