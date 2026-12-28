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

export interface ExportBackupIpcResult {
  canceled: boolean;
  filePath?: string;
  fileName?: string;
  sizeBytes?: number;
  error?: string;
}

export interface PickAndValidateIpcResult {
  canceled: boolean;
  filePath: string | null;
  validation: BackupValidationResult | null;
}

export interface ConfirmRestoreIpcResult {
  ok: boolean;
  preRestorePath?: string;
  error?: string;
}

export interface MidataDesktopBridge {
  isDesktop: true;
  exportBackup: () => Promise<ExportBackupIpcResult>;
  selectBackupFolder: () => Promise<string | null>;
  openBackupFolder: (folderPath: string) => Promise<{ ok: boolean; error?: string }>;
  pickAndValidateBackup: () => Promise<PickAndValidateIpcResult>;
  confirmRestoreBackup: (filePath: string) => Promise<ConfirmRestoreIpcResult>;
}

declare global {
  interface Window {
    midataDesktop?: MidataDesktopBridge;
  }
}
