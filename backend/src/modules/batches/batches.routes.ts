import { Router } from 'express';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { uploadExcelMiddleware } from '../../middlewares/upload.middleware';
import {
  exportBatchController,
  listBatchRecordsController,
} from '../affiliates/affiliates.controller';
import {
  deleteBatchController,
  getBatchByIdController,
  listBatchAffiliatesController,
  listBatchesController,
  saveBatchCaptureController,
  uploadBatchController,
} from './batches.controller';

const router = Router();

router.use(authMiddleware);
router.get('/', listBatchesController);
router.post('/upload', uploadExcelMiddleware.single('file'), uploadBatchController);
router.get('/:batchId', getBatchByIdController);
router.delete('/:batchId', deleteBatchController);
router.get('/:batchId/affiliates', listBatchAffiliatesController);
router.get('/:batchId/records', listBatchRecordsController);
router.get('/:batchId/export', exportBatchController);
router.post('/:batchId/capture/:step', saveBatchCaptureController);

export const batchesRoutes = router;
