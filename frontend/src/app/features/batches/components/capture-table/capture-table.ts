import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { finalize } from 'rxjs';
import {
  AffiliatePreviewItem,
  CaptureConflictResponse,
  CaptureStep,
  PaginationMeta,
} from '../../../../core/models/batch.model';
import { BatchService } from '../../../../core/services/batch.service';
import { copyToClipboard } from '../../../../shared/utils/clipboard.util';

const PAGE_SIZE = 20;

@Component({
  selector: 'app-capture-table',
  imports: [FormsModule],
  templateUrl: './capture-table.html',
})
export class CaptureTable implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly batchService = inject(BatchService);

  readonly step = input.required<CaptureStep>();
  readonly title = input.required<string>();

  readonly batchId = signal<number>(0);
  readonly rows = signal<AffiliatePreviewItem[]>([]);
  readonly pagination = signal<PaginationMeta | null>(null);
  readonly isLoading = signal(true);
  readonly isSaving = signal(false);

  // Estado por fila (página actual)
  readonly draftTexts = signal<Record<number, string>>({});
  readonly errorReasons = signal<Record<number, string>>({});
  readonly copiedRowId = signal<number | null>(null);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly isAfiliadoStep = computed(() => this.step() === 'afiliado');
  readonly columnCount = computed(() => (this.isAfiliadoStep() ? 7 : 9));

  readonly errorCount = computed(() => Object.keys(this.errorReasons()).length);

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

  ngOnInit(): void {
    const idParam = this.route.parent?.snapshot.paramMap.get('batchId') ?? '';
    const numericId = Number(idParam);
    if (Number.isInteger(numericId) && numericId > 0) {
      this.batchId.set(numericId);
      this.loadPage(1);
    } else {
      this.isLoading.set(false);
      this.errorMessage.set('ID de base de datos no válido.');
    }
  }

  getFullName(row: AffiliatePreviewItem): string {
    const parts = [row.nombre, row.apellidoPaterno, row.apellidoMaterno]
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(' ') : '—';
  }

  getDraftText(affiliateId: number): string {
    return this.draftTexts()[affiliateId] ?? '';
  }

  onDraftChange(affiliateId: number, value: string): void {
    this.draftTexts.update((current) => ({
      ...current,
      [affiliateId]: value,
    }));

    if (this.errorReasons()[affiliateId]) {
      this.errorReasons.update((current) => {
        const next = { ...current };
        delete next[affiliateId];
        return next;
      });
    }
  }

  hasRowError(affiliateId: number): boolean {
    return Boolean(this.errorReasons()[affiliateId]);
  }

  getRowError(affiliateId: number): string | null {
    return this.errorReasons()[affiliateId] ?? null;
  }

  async copyCurpLink(affiliateId: number, url: string): Promise<void> {
    const ok = await copyToClipboard(url);
    if (!ok) {
      return;
    }
    this.copiedRowId.set(affiliateId);
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
    this.copiedTimer = setTimeout(() => {
      if (this.copiedRowId() === affiliateId) {
        this.copiedRowId.set(null);
      }
    }, 1500);
  }

  goToPage(page: number): void {
    const meta = this.pagination();
    if (!meta || page < 1 || page > meta.totalPages || page === meta.page) {
      return;
    }
    this.loadPage(page);
  }

  onAccept(): void {
    const id = this.batchId();
    const meta = this.pagination();
    const currentRows = this.rows();

    if (!id || !meta || currentRows.length === 0 || this.isSaving()) {
      return;
    }

    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.errorReasons.set({});
    this.isSaving.set(true);

    const payload = currentRows.map((row) => ({
      affiliateId: row.id,
      rawText: this.getDraftText(row.id),
    }));

    this.batchService
      .saveCapturePage(id, this.step(), payload)
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: (response) => {
          this.draftTexts.set({});
          this.errorReasons.set({});

          if (meta.hasNextPage) {
            this.loadPage(meta.page + 1, response.message);
          } else {
            this.loadPage(
              meta.page,
              `${response.message} Has llegado a la última página.`
            );
          }
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 409) {
            const conflictBody = err.error as CaptureConflictResponse;
            const nextErrors: Record<number, string> = {};
            const nextDrafts = { ...this.draftTexts() };

            for (const conflict of conflictBody?.conflicts ?? []) {
              nextErrors[conflict.affiliateId] = conflict.reason;
              nextDrafts[conflict.affiliateId] = '';
            }

            this.errorReasons.set(nextErrors);
            this.draftTexts.set(nextDrafts);
            this.errorMessage.set(
              conflictBody?.message ||
                'Se detectaron textos duplicados. Corrige las filas resaltadas.'
            );
            return;
          }

          if (err instanceof HttpErrorResponse && typeof err.error?.message === 'string') {
            this.errorMessage.set(err.error.message);
            return;
          }

          this.errorMessage.set(
            'Ocurrió un error al guardar los datos de la página actual.'
          );
        },
      });
  }

  private loadPage(page: number, bannerMessage?: string): void {
    const id = this.batchId();
    if (!id) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.errorReasons.set({});
    this.draftTexts.set({});

    if (bannerMessage) {
      this.successMessage.set(bannerMessage);
    } else {
      this.successMessage.set(null);
    }

    this.batchService
      .listBatchAffiliates(id, page, PAGE_SIZE, this.step())
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: (response) => {
          this.rows.set(response.items);
          this.pagination.set(response.pagination);
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 0) {
            this.errorMessage.set('No se pudo conectar con el servidor backend.');
            return;
          }
          this.errorMessage.set(
            'Ocurrió un error al cargar los registros de esta etapa.'
          );
        },
      });
  }
}
