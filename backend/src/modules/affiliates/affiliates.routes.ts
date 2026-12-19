import { Router } from 'express';
import { authMiddleware } from '../../middlewares/auth.middleware';
import {
  getAffiliateDetailController,
  updateAffiliatePhoneController,
} from './affiliates.controller';

const router = Router();

router.use(authMiddleware);
router.get('/:id', getAffiliateDetailController);
router.patch('/:id/phone', updateAffiliatePhoneController);

export const affiliatesRoutes = router;
