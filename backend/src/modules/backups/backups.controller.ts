import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { HttpError } from '../../middlewares/error.middleware';
import {
  createBackup,
  formatLocalDate,
  listBackups,
  updateBackupSettings,
  validateSqliteBackup,
} from './backups.service';

function unlinkSafe(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignorar errores de limpieza (ej. ENOENT)
  }
}

export function listBackupsController(
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  try {
    const result = listBackups();
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function exportBackupController(
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const tempPath = path.join(
    os.tmpdir(),
    `midata-export-${crypto.randomUUID()}.db`
  );
  const downloadName = `midata-backup-${formatLocalDate(new Date())}.db`;

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    unlinkSafe(tempPath);
  };

  try {
    await createBackup(tempPath);

    res.once('finish', cleanup);
    res.once('close', cleanup);
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.download(tempPath, downloadName, (err) => {
      cleanup();
      if (err && !res.headersSent) {
        next(err);
      }
    });
  } catch (error) {
    cleanup();
    next(error);
  }
}

export async function validateBackupController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const tempPath = req.file?.path;

  if (!tempPath) {
    next(new HttpError(400, 'Debes adjuntar un archivo de respaldo para validar.'));
    return;
  }

  try {
    // validateSqliteBackup espera await tempClient.$disconnect() en su propio finally
    // antes de retornar, evitando bloqueos EBUSY al eliminar el temporal en Windows.
    const result = await validateSqliteBackup(tempPath);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  } finally {
    unlinkSafe(tempPath);
  }
}

export function updateBackupSettingsController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  try {
    const updated = updateBackupSettings(req.body);
    res.status(200).json(updated);
  } catch (error) {
    next(error);
  }
}
