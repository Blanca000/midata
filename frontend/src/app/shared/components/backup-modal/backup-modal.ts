import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize, firstValueFrom } from 'rxjs';
import {
  BackupFileInfo,
  BackupValidationResult,
} from '../../../core/models/backup.model';
import { BackupService } from '../../../core/services/backup.service';

@Component({
  selector: 'app-backup-modal',
  imports: [FormsModule, DatePipe],
  templateUrl: './backup-modal.html',
})
export class BackupModal implements OnChanges {
  private readonly backupService = inject(BackupService);

  @Input() open = false;
  @Output() closed = new EventEmitter<void>();
  @ViewChild('webFileInput') webFileInput?: ElementRef<HTMLInputElement>;

  readonly isDesktop = this.backupService.isDesktop;

  readonly isLoading = signal(false);
  readonly isExporting = signal(false);
  readonly isValidating = signal(false);
  readonly isRestoring = signal(false);
  readonly isSavingSettings = signal(false);

  readonly backupDir = signal('');
  readonly backupDirInput = signal('');
  readonly retentionDaysInput = signal<number>(14);
  readonly isDefaultDir = signal(true);
  readonly dirAccessible = signal(true);
  readonly files = signal<BackupFileInfo[]>([]);

  readonly statusMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);

  // Flujo de validación / confirmación de restauración
  readonly pendingRestorePath = signal<string | null>(null);
  readonly validationResult = signal<BackupValidationResult | null>(null);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open'] && this.open) {
      this.resetMessages();
      this.clearValidation();
      this.loadBackups();
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.open && !this.isRestoring() && !this.isExporting()) {
      this.close();
    }
  }

  close(): void {
    if (this.isRestoring()) {
      return;
    }
    this.closed.emit();
  }

  loadBackups(): void {
    this.isLoading.set(true);
    this.backupService
      .listBackups()
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: (data) => {
          this.backupDir.set(data.backupDir);
          this.backupDirInput.set(data.backupDir);
          this.retentionDaysInput.set(data.retentionDays);
          this.isDefaultDir.set(data.isDefaultDir);
          this.dirAccessible.set(data.dirAccessible);
          this.files.set(data.files);
        },
        error: (err: unknown) => {
          this.errorMessage.set(
            this.extractHttpError(err, 'No se pudo cargar la configuración de respaldos.')
          );
        },
      });
  }

  async onExportBackup(): Promise<void> {
    if (this.isExporting() || this.isRestoring()) {
      return;
    }

    this.resetMessages();
    this.isExporting.set(true);

    try {
      if (this.isDesktop) {
        const result = await this.backupService.exportBackupDesktop();
        if (result.canceled) {
          return;
        }
        if (result.error) {
          this.errorMessage.set(result.error);
          return;
        }
        this.statusMessage.set(
          `Respaldo exportado correctamente: ${result.fileName ?? result.filePath}.`
        );
        this.loadBackups();
      } else {
        const { fileName } = await this.backupService.exportBackupWeb();
        this.statusMessage.set(`Respaldo descargado: ${fileName}.`);
      }
    } catch (err: unknown) {
      this.errorMessage.set(
        this.extractHttpError(err, 'No se pudo exportar el respaldo.')
      );
    } finally {
      this.isExporting.set(false);
    }
  }

  async onStartRestore(): Promise<void> {
    if (this.isValidating() || this.isRestoring()) {
      return;
    }

    this.resetMessages();
    this.clearValidation();

    if (!this.isDesktop) {
      this.webFileInput?.nativeElement.click();
      return;
    }

    this.isValidating.set(true);
    try {
      const result = await this.backupService.pickAndValidateDesktop();
      if (result.canceled) {
        return;
      }
      this.pendingRestorePath.set(result.filePath);
      this.validationResult.set(result.validation);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof Error
          ? err.message
          : 'No se pudo validar el archivo seleccionado.'
      );
    } finally {
      this.isValidating.set(false);
    }
  }

  async onWebFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }

    this.resetMessages();
    this.clearValidation();
    this.isValidating.set(true);

    try {
      const validation = await firstValueFrom(
        this.backupService.validateBackupHttp(file)
      );
      this.pendingRestorePath.set(file.name);
      this.validationResult.set(validation);
    } catch (err: unknown) {
      this.errorMessage.set(
        this.extractHttpError(err, 'No se pudo validar el archivo de respaldo.')
      );
    } finally {
      this.isValidating.set(false);
    }
  }

  async onConfirmRestore(): Promise<void> {
    const filePath = this.pendingRestorePath();
    const validation = this.validationResult();
    if (!this.isDesktop || !filePath || !validation?.valid || this.isRestoring()) {
      return;
    }

    this.resetMessages();
    this.isRestoring.set(true);

    try {
      const result = await this.backupService.confirmRestoreDesktop(filePath);
      if (!result.ok) {
        this.errorMessage.set(
          result.error ?? 'No se pudo restaurar la base de datos.'
        );
        this.isRestoring.set(false);
        return;
      }
      this.statusMessage.set(
        'Respaldo restaurado. Reiniciando la aplicación...'
      );
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof Error
          ? err.message
          : 'Error inesperado al restaurar la base de datos.'
      );
      this.isRestoring.set(false);
    }
  }

  clearValidation(): void {
    this.pendingRestorePath.set(null);
    this.validationResult.set(null);
  }

  async onChangeFolder(): Promise<void> {
    if (this.isSavingSettings()) {
      return;
    }

    this.resetMessages();
    if (this.isDesktop) {
      const selected = await this.backupService.selectBackupFolderDesktop();
      if (!selected) {
        return;
      }
      this.saveSettings({ backupDir: selected });
      return;
    }

    const typed = this.backupDirInput().trim();
    if (!typed) {
      this.errorMessage.set('Ingresa una ruta de carpeta válida.');
      return;
    }
    this.saveSettings({ backupDir: typed });
  }

  async onOpenFolder(): Promise<void> {
    if (!this.isDesktop || !this.backupDir()) {
      return;
    }
    this.resetMessages();
    const result = await this.backupService.openBackupFolderDesktop(
      this.backupDir()
    );
    if (!result.ok) {
      this.errorMessage.set(
        result.error ?? 'No se pudo abrir la carpeta de respaldos.'
      );
    }
  }

  onResetDefaultFolder(): void {
    if (this.isSavingSettings() || this.isDefaultDir()) {
      return;
    }
    this.resetMessages();
    this.saveSettings({ backupDir: null });
  }

  onSaveRetention(): void {
    if (this.isSavingSettings()) {
      return;
    }
    this.resetMessages();

    const parsed = Number(this.retentionDaysInput());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
      this.errorMessage.set('La retención debe ser un número entero entre 1 y 90.');
      return;
    }

    this.saveSettings({ retentionDays: parsed });
  }

  getFileKind(name: string): { label: string; badgeClass: string } {
    const lower = name.toLowerCase();
    if (lower.startsWith('auto-')) {
      return {
        label: 'Auto',
        badgeClass: 'bg-primary-container text-on-primary-container border border-primary/20',
      };
    }
    if (lower.startsWith('pre-restore-')) {
      return {
        label: 'Pre-restauración',
        badgeClass: 'bg-warning-surface text-warning-text border border-warning/40',
      };
    }
    return {
      label: 'Manual',
      badgeClass: 'bg-surface-subtle text-on-surface-muted border border-border-subtle',
    };
  }

  formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) {
      return '0 B';
    }
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  private saveSettings(payload: {
    backupDir?: string | null;
    retentionDays?: number;
  }): void {
    this.isSavingSettings.set(true);
    this.backupService
      .updateSettings(payload)
      .pipe(finalize(() => this.isSavingSettings.set(false)))
      .subscribe({
        next: (updated) => {
          this.backupDir.set(updated.backupDir);
          this.backupDirInput.set(updated.backupDir);
          this.retentionDaysInput.set(updated.retentionDays);
          this.isDefaultDir.set(updated.isDefaultDir);
          this.statusMessage.set('Configuración de respaldos guardada.');
          this.loadBackups();
        },
        error: (err: unknown) => {
          this.errorMessage.set(
            this.extractHttpError(err, 'No se pudo actualizar la configuración.')
          );
        },
      });
  }

  private resetMessages(): void {
    this.statusMessage.set(null);
    this.errorMessage.set(null);
  }

  private extractHttpError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) {
        return 'No se pudo conectar con el servidor local.';
      }
      if (typeof err.error?.message === 'string') {
        return err.error.message;
      }
    }
    if (err instanceof Error && err.message) {
      return err.message;
    }
    return fallback;
  }
}
