import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { API_CONFIG } from '../config/api.config';
import {
  BackupSettingsResponse,
  BackupValidationResult,
  ConfirmRestoreIpcResult,
  ExportBackupIpcResult,
  ListBackupsResult,
  PickAndValidateIpcResult,
} from '../models/backup.model';

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${API_CONFIG.baseUrl}/backups`;

  readonly isDesktop = Boolean(
    typeof window !== 'undefined' && window.midataDesktop?.isDesktop
  );

  listBackups(): Observable<ListBackupsResult> {
    return this.http.get<ListBackupsResult>(this.baseUrl);
  }

  updateSettings(payload: {
    backupDir?: string | null;
    retentionDays?: number;
  }): Observable<BackupSettingsResponse> {
    return this.http.put<BackupSettingsResponse>(
      `${this.baseUrl}/settings`,
      payload
    );
  }

  exportBackupHttp(): Observable<HttpResponse<Blob>> {
    return this.http.post(
      `${this.baseUrl}/export`,
      {},
      { observe: 'response', responseType: 'blob' }
    );
  }

  validateBackupHttp(file: File): Observable<BackupValidationResult> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<BackupValidationResult>(
      `${this.baseUrl}/validate`,
      formData
    );
  }

  async exportBackupDesktop(): Promise<ExportBackupIpcResult> {
    if (!window.midataDesktop) {
      return {
        canceled: false,
        error: 'El modo escritorio no está disponible.',
      };
    }
    return window.midataDesktop.exportBackup();
  }

  async exportBackupWeb(): Promise<{ fileName: string }> {
    const response = await firstValueFrom(this.exportBackupHttp());
    const blob = response.body;
    if (!blob) {
      throw new Error('El servidor no devolvió contenido para el respaldo.');
    }

    const disposition = response.headers.get('Content-Disposition');
    const now = new Date();
    const fallbackName = `midata-backup-${now.getFullYear()}-${String(
      now.getMonth() + 1
    ).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.db`;
    const fileName = this.extractFileName(disposition) ?? fallbackName;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return { fileName };
  }

  async pickAndValidateDesktop(): Promise<PickAndValidateIpcResult> {
    if (!window.midataDesktop) {
      return {
        canceled: false,
        filePath: null,
        validation: {
          valid: false,
          reason: 'El modo escritorio no está disponible.',
        },
      };
    }
    return window.midataDesktop.pickAndValidateBackup();
  }

  async confirmRestoreDesktop(
    filePath: string
  ): Promise<ConfirmRestoreIpcResult> {
    if (!window.midataDesktop) {
      return {
        ok: false,
        error: 'La restauración con reinicio automático requiere la app de escritorio.',
      };
    }
    return window.midataDesktop.confirmRestoreBackup(filePath);
  }

  async selectBackupFolderDesktop(): Promise<string | null> {
    if (!window.midataDesktop) {
      return null;
    }
    return window.midataDesktop.selectBackupFolder();
  }

  async openBackupFolderDesktop(
    folderPath: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!window.midataDesktop) {
      return { ok: false, error: 'Disponible solo en la app de escritorio.' };
    }
    return window.midataDesktop.openBackupFolder(folderPath);
  }

  private extractFileName(disposition: string | null): string | null {
    if (!disposition) {
      return null;
    }
    const match = disposition.match(
      /filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i
    );
    return match ? decodeURIComponent(match[1].trim()) : null;
  }
}
