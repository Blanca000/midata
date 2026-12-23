import { z } from 'zod';
import {
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../../config/config-store';

export const updateBackupSettingsSchema = z
  .object({
    backupDir: z
      .string({ invalid_type_error: 'backupDir debe ser texto o null.' })
      .trim()
      .min(1, 'La carpeta de respaldos no puede estar vacía.')
      .nullable()
      .optional(),
    retentionDays: z
      .number({ invalid_type_error: 'retentionDays debe ser un número entero.' })
      .int('retentionDays debe ser un número entero.')
      .min(
        MIN_RETENTION_DAYS,
        `retentionDays debe estar entre ${MIN_RETENTION_DAYS} y ${MAX_RETENTION_DAYS}.`
      )
      .max(
        MAX_RETENTION_DAYS,
        `retentionDays debe estar entre ${MIN_RETENTION_DAYS} y ${MAX_RETENTION_DAYS}.`
      )
      .optional(),
  })
  .refine(
    (data) => data.backupDir !== undefined || data.retentionDays !== undefined,
    { message: 'Debes proporcionar al menos backupDir o retentionDays.' }
  );

export type UpdateBackupSettingsInput = z.infer<typeof updateBackupSettingsSchema>;

export interface BackupFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface BackupSettingsResponse {
  backupDir: string;
  retentionDays: number;
  isDefaultDir: boolean;
}

export interface ListBackupsResult extends BackupSettingsResponse {
  dirAccessible: boolean;
  files: BackupFileInfo[];
}

export interface CreateBackupResult {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AutoBackupResult {
  created: boolean;
  filePath: string | null;
  fileName: string | null;
  deletedFiles: string[];
  error?: string;
}

export interface BackupValidationSuccess {
  valid: true;
  fileName: string;
  sizeBytes: number;
  integrityCheck: 'ok';
  batchesCount: number;
  affiliatesCount: number;
  loansCount: number;
  usersCount: number;
}

export interface BackupValidationFailure {
  valid: false;
  reason: string;
  missingTables?: string[];
}

export type BackupValidationResult =
  | BackupValidationSuccess
  | BackupValidationFailure;
