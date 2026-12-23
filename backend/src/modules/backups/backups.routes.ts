import crypto from 'crypto';
import os from 'os';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { validateBody } from '../../middlewares/validate.middleware';
import {
  exportBackupController,
  listBackupsController,
  updateBackupSettingsController,
  validateBackupController,
} from './backups.controller';
import { updateBackupSettingsSchema } from './backups.schema';

const MAX_BACKUP_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

const backupUploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, os.tmpdir());
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
      cb(null, `midata-validate-${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: MAX_BACKUP_FILE_SIZE_BYTES,
    files: 1,
  },
});

const router = Router();

router.use(authMiddleware);
router.get('/', listBackupsController);
router.post('/export', exportBackupController);
router.post('/validate', backupUploadMiddleware.single('file'), validateBackupController);
router.put('/settings', validateBody(updateBackupSettingsSchema), updateBackupSettingsController);

export const backupsRoutes = router;
