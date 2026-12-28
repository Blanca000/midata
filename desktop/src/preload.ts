import { contextBridge, ipcRenderer } from 'electron';

export interface ExportBackupIpcResult {
  canceled: boolean;
  filePath?: string;
  fileName?: string;
  sizeBytes?: number;
  error?: string;
}

export interface BackupValidationResult {
  valid: boolean;
  fileName?: string;
  sizeBytes?: number;
  integrityCheck?: 'ok';
  batchesCount?: number;
  affiliatesCount?: number;
  loansCount?: number;
  usersCount?: number;
  reason?: string;
  missingTables?: string[];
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

const desktopBridge = {
  isDesktop: true as const,
  exportBackup: (): Promise<ExportBackupIpcResult> =>
    ipcRenderer.invoke('backups:export'),
  selectBackupFolder: (): Promise<string | null> =>
    ipcRenderer.invoke('backups:selectFolder'),
  openBackupFolder: (folderPath: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('backups:openFolder', folderPath),
  pickAndValidateBackup: (): Promise<PickAndValidateIpcResult> =>
    ipcRenderer.invoke('backups:pickAndValidate'),
  confirmRestoreBackup: (filePath: string): Promise<ConfirmRestoreIpcResult> =>
    ipcRenderer.invoke('backups:confirmRestore', filePath),
};

contextBridge.exposeInMainWorld('midataDesktop', desktopBridge);
