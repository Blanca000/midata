import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { BatchSummary } from '../../../core/models/batch.model';
import { AuthService } from '../../../core/services/auth.service';
import { BatchService } from '../../../core/services/batch.service';
import { BrandMark } from '../../../shared/components/brand-mark/brand-mark';
import { BackupModal } from '../../../shared/components/backup-modal/backup-modal';

@Component({
  selector: 'app-batch-list',
  imports: [FormsModule, DatePipe, BrandMark, BackupModal],
  templateUrl: './batch-list.html',
})
export class BatchList implements OnInit {
  private readonly batchService = inject(BatchService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly batches = signal<BatchSummary[]>([]);
  readonly searchQuery = signal('');
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  // Modal de confirmación para eliminar BD
  readonly batchPendingDelete = signal<BatchSummary | null>(null);
  readonly isDeleting = signal(false);
  readonly deleteError = signal<string | null>(null);
  readonly isBackupModalOpen = signal(false);

  readonly filteredBatches = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const list = this.batches();
    if (!query) {
      return list;
    }
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.fileName.toLowerCase().includes(query) ||
        this.getStatusLabel(item).toLowerCase().includes(query)
    );
  });

  readonly countLabel = computed(() => {
    const count = this.filteredBatches().length;
    return `${count} ${count === 1 ? 'base de datos en progreso' : 'bases de datos en progreso'}`;
  });

  ngOnInit(): void {
    this.loadBatches();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.batchPendingDelete() && !this.isDeleting()) {
      this.closeDeleteModal();
    }
  }

  loadBatches(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.batchService
      .listBatches()
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: (data) => {
          this.batches.set(data);
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 0) {
            this.errorMessage.set(
              'No se pudo conectar con el backend para cargar las bases de datos.'
            );
            return;
          }
          this.errorMessage.set(
            'Ocurrió un error al obtener las bases de datos.'
          );
        },
      });
  }

  getStatusLabel(batch: BatchSummary): string {
    return batch.pendingPhones > 0 ? 'Pendiente teléfonos' : 'En captura';
  }

  continueBatch(batchId: number): void {
    void this.router.navigate(['/batches', batchId, 'datos-afiliado']);
  }

  openDeleteModal(batch: BatchSummary): void {
    this.deleteError.set(null);
    this.batchPendingDelete.set(batch);
  }

  closeDeleteModal(): void {
    if (this.isDeleting()) {
      return;
    }
    this.batchPendingDelete.set(null);
    this.deleteError.set(null);
  }

  confirmDeleteBatch(): void {
    const target = this.batchPendingDelete();
    if (!target || this.isDeleting()) {
      return;
    }

    this.isDeleting.set(true);
    this.deleteError.set(null);

    this.batchService
      .deleteBatch(target.id)
      .pipe(finalize(() => this.isDeleting.set(false)))
      .subscribe({
        next: (response) => {
          this.batchPendingDelete.set(null);
          this.deleteError.set(null);
          this.batches.update((list) =>
            list.filter((item) => item.id !== target.id)
          );
          this.successMessage.set(
            response.message || `Base de datos "${target.name}" eliminada.`
          );
          setTimeout(() => this.successMessage.set(null), 4000);
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && typeof err.error?.message === 'string') {
            this.deleteError.set(err.error.message);
            return;
          }
          this.deleteError.set(
            'No se pudo eliminar la base de datos. Intenta nuevamente.'
          );
        },
      });
  }

  onNewBatch(): void {
    void this.router.navigate(['/batches/new']);
  }

  logout(): void {
    this.authService.logout(true);
  }
}
