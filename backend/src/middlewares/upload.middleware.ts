import path from 'path';
import multer from 'multer';
import { HttpError } from './error.middleware';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
]);

export const uploadExcelMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.xlsx') {
      cb(new HttpError(400, 'Solo se admiten archivos Excel con extensión .xlsx.'));
      return;
    }

    if (file.mimetype && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new HttpError(400, 'Tipo de archivo no válido. Sube un archivo .xlsx válido.'));
      return;
    }

    cb(null, true);
  },
});
