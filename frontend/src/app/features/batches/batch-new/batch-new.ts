import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import {
  AffiliatePreviewItem,
  BatchDetail,
  PaginationMeta,
} from '../../../core/models/batch.model';
import { AuthService } from '../../../core/services/auth.service';
import { BatchService } from '../../../core/services/batch.service';
import { BrandMark } from '../../../shared/components/brand-mark/brand-mark';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const PAGE_SIZE = 20;

@Component({
  selector: 'app-batch-new',
  imports: [FormsModule, RouterLink, BrandMark],
  templateUrl: './batch-new.html',
})
export class BatchNew {
  private readonly batchService = inject(BatchService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly batchName = signal('');
  readonly selectedFile = signal<File | null>(null);
  readonly isDragging = signal(false);
  readonly isUploading = signal(false);
  readonly isLoadingPage = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly uploadedBatch = signal<BatchDetail | null>(null);
  readonly affiliates = signal<AffiliatePreviewItem[]>([]);
  readonly pagination = signal<PaginationMeta | null>(null);

  readonly activeFileName = computed(() => {
    const uploaded = this.uploadedBatch();
    if (uploaded) {
      return uploaded.fileName;
    }
    return this.selectedFile()?.name ?? null;
  });

  readonly paginationSummary = computed(() => {
    const meta = this.pagination();
    if (!meta || meta.totalItems === 0) {
      return 'Mostrando 0 de 0 registros';
    }
    const start = (meta.page - 1) * meta.limit + 1;
    const end = Math.min(start + meta.limit - 1, meta.totalItems);
    return `Mostrando ${start}–${end} de ${meta.totalItems} registros`;
  });

  readonly visiblePages = computed(() => {
    const meta = this.pagination();
    if (!meta) {
      return [] as number[];
    }
    const total = meta.totalPages;
    const current = meta.page;

    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }

    const start = Math.max(1, current - 2);
    const end = Math.min(total, start + 4);
    const adjustedStart = Math.max(1, end - 4);
    return Array.from(
      { length: end - adjustedStart + 1 },
      (_, index) => adjustedStart + index
    );
  });

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.handleFile(file);
    input.value = '';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0] ?? null;
    this.handleFile(file);
  }

  clearFile(): void {
    this.selectedFile.set(null);
    this.errorMessage.set(null);
  }

  uploadFile(): void {
    const file = this.selectedFile();
    if (!file) {
      this.errorMessage.set('Selecciona un archivo Excel (.xlsx) antes de cargar.');
      return;
    }

    this.errorMessage.set(null);
    this.isUploading.set(true);

    this.batchService
      .uploadBatch(file, this.batchName())
      .pipe(finalize(() => this.isUploading.set(false)))
      .subscribe({
        next: (batch) => {
          this.uploadedBatch.set(batch);
          this.selectedFile.set(null);
          this.loadAffiliatesPage(batch.id, 1);
        },
        error: (err: unknown) => {
          this.errorMessage.set(this.extractErrorMessage(err, 'No se pudo procesar el archivo Excel.'));
        },
      });
  }

  goToPage(page: number): void {
    const batch = this.uploadedBatch();
    const meta = this.pagination();
    if (!batch || !meta) {
      return;
    }
    if (page < 1 || page > meta.totalPages || page === meta.page) {
      return;
    }
    this.loadAffiliatesPage(batch.id, page);
  }

  goNext(): void {
    const batch = this.uploadedBatch();
    if (!batch) {
      return;
    }
    void this.router.navigate(['/batches', batch.id, 'datos-afiliado']);
  }

  logout(): void {
    this.authService.logout(true);
  }

  private handleFile(file: File | null): void {
    if (!file) {
      return;
    }

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      this.errorMessage.set('Formato no admitido. Selecciona un archivo .xlsx.');
      this.selectedFile.set(null);
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      this.errorMessage.set('El archivo excede el tamaño máximo permitido (10 MB).');
      this.selectedFile.set(null);
      return;
    }

    this.errorMessage.set(null);
    this.selectedFile.set(file);
  }

  private loadAffiliatesPage(batchId: number, page: number): void {
    this.isLoadingPage.set(true);
    this.errorMessage.set(null);

    this.batchService
      .listBatchAffiliates(batchId, page, PAGE_SIZE)
      .pipe(finalize(() => this.isLoadingPage.set(false)))
      .subscribe({
        next: (response) => {
          this.affiliates.set(response.items);
          this.pagination.set(response.pagination);
        },
        error: (err: unknown) => {
          this.errorMessage.set(
            this.extractErrorMessage(err, 'No se pudieron cargar los registros paginados.')
          );
        },
      });
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) {
        return 'No se pudo conectar con el servidor backend.';
      }
      if (typeof err.error?.message === 'string' && err.error.message.trim()) {
        return err.error.message;
      }
    }
    return fallback;
  }
}
