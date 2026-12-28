import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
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
  private readonly destroyRef = inject(DestroyRef);

  readonly step = input.required<CaptureStep>();
  readonly title = input.required<string>();

  readonly batchId = signal<number>(0);
  readonly rows = signal<AffiliatePreviewItem[]>([]);
  readonly pagination = signal<PaginationMeta | null>(null);
  readonly isLoading = signal(true);
  readonly isSaving = signal(false);

  // Almacén en memoria para textos/HTML grandes pegados (evita insertarlos en el DOM del textarea)
  private readonly pastedPayloads = new Map<number, string>();
  readonly pastedMeta = signal<Record<number, { label: string }>>({});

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
    this.destroyRef.onDestroy(() => {
      this.clearAllPastedPayloads();
      if (this.copiedTimer) {
        clearTimeout(this.copiedTimer);
        this.copiedTimer = null;
      }
    });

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

  hasPastedPayload(affiliateId: number): boolean {
    return Boolean(this.pastedMeta()[affiliateId]);
  }

  getPastedLabel(affiliateId: number): string {
    return this.pastedMeta()[affiliateId]?.label ?? '';
  }

  onPaste(affiliateId: number, event: ClipboardEvent): void {
    const raw = event.clipboardData?.getData('text') ?? '';
    if (!raw) {
      return;
    }

    // Interceptar textos multilínea o extensos (HTML SISTRAP, Datos Solicitante, Detalle Concepto)
    // para no renderizar cientos de KB dentro del DOM del textarea.
    if (raw.includes('\n') || raw.length >= 160) {
      event.preventDefault();
      this.pastedPayloads.set(affiliateId, raw);

      const label =
        raw.length >= 1024
          ? `${(raw.length / 1024).toFixed(0)} KB`
          : `${raw.length} car.`;

      this.pastedMeta.update((current) => ({
        ...current,
        [affiliateId]: { label },
      }));

      // Limpiar texto corto previo del input para mostrar solo el placeholder de estado
      if (this.draftTexts()[affiliateId]) {
        this.draftTexts.update((current) => {
          const next = { ...current };
          delete next[affiliateId];
          return next;
        });
      }

      if (this.errorReasons()[affiliateId]) {
        this.errorReasons.update((current) => {
          const next = { ...current };
          delete next[affiliateId];
          return next;
        });
      }
    }
  }

  clearPastedRow(affiliateId: number): void {
    this.pastedPayloads.delete(affiliateId);
    if (this.pastedMeta()[affiliateId]) {
      this.pastedMeta.update((current) => {
        const next = { ...current };
        delete next[affiliateId];
        return next;
      });
    }
    if (this.draftTexts()[affiliateId]) {
      this.draftTexts.update((current) => {
        const next = { ...current };
        delete next[affiliateId];
        return next;
      });
    }
    if (this.errorReasons()[affiliateId]) {
      this.errorReasons.update((current) => {
        const next = { ...current };
        delete next[affiliateId];
        return next;
      });
    }
  }

  private clearAllPastedPayloads(): void {
    this.pastedPayloads.clear();
    this.pastedMeta.set({});
  }

  onDraftChange(affiliateId: number, value: string): void {
    // Si el usuario edita o borra manualmente, eliminar cualquier HTML previo en el Map
    // para evitar enviar un pegado anterior por error.
    if (this.pastedPayloads.has(affiliateId)) {
      this.pastedPayloads.delete(affiliateId);
      this.pastedMeta.update((current) => {
        const next = { ...current };
        delete next[affiliateId];
        return next;
      });
    }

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
      rawText:
        this.pastedPayloads.get(row.id) ?? this.getDraftText(row.id),
    }));

    this.batchService
      .saveCapturePage(id, this.step(), payload)
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: (response) => {
          this.clearAllPastedPayloads();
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
            const nextMeta = { ...this.pastedMeta() };

            for (const conflict of conflictBody?.conflicts ?? []) {
              nextErrors[conflict.affiliateId] = conflict.reason;
              nextDrafts[conflict.affiliateId] = '';
              this.pastedPayloads.delete(conflict.affiliateId);
              delete nextMeta[conflict.affiliateId];
            }

            this.errorReasons.set(nextErrors);
            this.draftTexts.set(nextDrafts);
            this.pastedMeta.set(nextMeta);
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
    this.clearAllPastedPayloads();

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
