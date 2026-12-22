import { Router } from 'express';
import { authMiddleware } from '../../middlewares/auth.middleware';
import {
  getAffiliateDetailController,
  updateAffiliatePhoneController,
  updateLoanImporteController,
} from './affiliates.controller';

const router = Router();

router.use(authMiddleware);
router.patch('/loans/:loanId', updateLoanImporteController);
router.get('/:id', getAffiliateDetailController);
router.patch('/:id/phone', updateAffiliatePhoneController);

export const affiliatesRoutes = router;
