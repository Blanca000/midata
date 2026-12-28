import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, finalize } from 'rxjs';
import {
  AffiliateRecordItem,
  BatchPhoneCounts,
  LoanItem,
  PaginationMeta,
  RecordsFilter,
} from '../../../../core/models/batch.model';
import { BatchService } from '../../../../core/services/batch.service';
import { copyToClipboard } from '../../../../shared/utils/clipboard.util';

const PAGE_SIZE = 20;

interface FilterTabDef {
  id: RecordsFilter;
  label: string;
}

const FILTER_TABS: FilterTabDef[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'sin_telefono_todos', label: 'Sin teléfono (Todos)' },
  { id: 'pendientes_url', label: 'Pendientes con URL' },
  { id: 'sin_telefono_url', label: 'Sin teléfono ni URL' },
  { id: 'con_telefono', label: 'Con teléfono' },
];

@Component({
  selector: 'app-ver-datos',
  imports: [FormsModule, DatePipe],
  templateUrl: './ver-datos.html',
})
export class VerDatos implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly batchService = inject(BatchService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly search$ = new Subject<string>();

  readonly filterTabs = FILTER_TABS;

  readonly batchId = signal<number>(0);
  readonly activeFilter = signal<RecordsFilter>('todos');
  readonly searchQuery = signal<string>('');
  readonly appliedSearch = signal<string>('');

  readonly records = signal<AffiliateRecordItem[]>([]);
  readonly counts = signal<BatchPhoneCounts>({
    todos: 0,
    sin_telefono_todos: 0,
    pendientes_url: 0,
    sin_telefono_url: 0,
    con_telefono: 0,
  });
  readonly pagination = signal<PaginationMeta | null>(null);

  readonly isLoading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly feedbackMessage = signal<string | null>(null);

  // Edición rápida de teléfono en "Pendientes con URL"
  readonly phoneDrafts = signal<Record<number, string>>({});
  readonly focusedRowId = signal<number | null>(null);
  readonly savingPhoneIds = signal<Record<number, boolean>>({});
  readonly rowErrors = signal<Record<number, string>>({});

  // Panel lateral deslizante
  readonly selectedRecord = signal<AffiliateRecordItem | null>(null);
  readonly editingLoanId = signal<number | null>(null);
  readonly loanAmountDraft = signal<string>('');
  readonly savingLoanId = signal<number | null>(null);
  readonly loanAmountError = signal<string | null>(null);
  readonly copiedRowId = signal<number | null>(null);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  readonly detailUrlCopied = signal<boolean>(false);
  private detailCopiedTimer: ReturnType<typeof setTimeout> | null = null;

  readonly showUrlColumns = computed(
    () => this.activeFilter() === 'pendientes_url'
  );
  readonly columnCount = computed(() => (this.showUrlColumns() ? 8 : 6));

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
      if (this.detailCopiedTimer) {
        clearTimeout(this.detailCopiedTimer);
        this.detailCopiedTimer = null;
      }
    });

    this.search$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((query) => {
        this.appliedSearch.set(query);
        this.loadRecords(1);
      });

    const idParam = this.route.parent?.snapshot.paramMap.get('batchId') ?? '';
    const numericId = Number(idParam);
    if (Number.isInteger(numericId) && numericId > 0) {
      this.batchId.set(numericId);
      this.loadRecords(1);
    } else {
      this.isLoading.set(false);
      this.errorMessage.set('ID de base de datos no válido.');
    }
  }

  onSearchInput(value: string): void {
    this.searchQuery.set(value);
    this.search$.next(value);
  }

  selectFilter(filter: RecordsFilter): void {
    if (this.activeFilter() === filter) {
      return;
    }
    this.activeFilter.set(filter);
    this.focusedRowId.set(null);
    this.rowErrors.set({});
    this.feedbackMessage.set(null);
    this.loadRecords(1);
  }

  getCountForTab(filter: RecordsFilter): number {
    return this.counts()[filter];
  }

  getFullName(row: AffiliateRecordItem): string {
    const parts = [row.apellidoPaterno, row.apellidoMaterno, row.nombre]
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(' ') : '—';
  }

  getFullAddress(row: AffiliateRecordItem): string {
    const parts = [
      row.direccion?.trim(),
      row.colonia?.trim() ? `Col. ${row.colonia.trim()}` : '',
      row.cp?.trim() ? `C.P. ${row.cp.trim()}` : '',
      row.municipio?.trim(),
      row.entidad?.trim(),
    ].filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(', ') : '—';
  }

  formatCurrency(value: number | null | undefined): string {
    if (value === null || value === undefined || Number.isNaN(value)) {
      return '—';
    }
    const formatted = Math.abs(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return value < 0 ? `-$ ${formatted}` : `$ ${formatted}`;
  }

  getPhoneDraft(affiliateId: number): string {
    return this.phoneDrafts()[affiliateId] ?? '';
  }

  onPhoneDraftChange(affiliateId: number, value: string): void {
    this.phoneDrafts.update((current) => ({
      ...current,
      [affiliateId]: value,
    }));
    if (this.rowErrors()[affiliateId]) {
      this.rowErrors.update((current) => {
        const next = { ...current };
        delete next[affiliateId];
        return next;
      });
    }
  }

  onPhoneFocus(affiliateId: number): void {
    this.focusedRowId.set(affiliateId);
  }

  onPhoneBlur(affiliateId: number): void {
    if (this.focusedRowId() === affiliateId) {
      this.focusedRowId.set(null);
    }
  }

  isRowHighlighted(affiliateId: number): boolean {
    return (
      this.focusedRowId() === affiliateId ||
      Boolean(this.getPhoneDraft(affiliateId).trim())
    );
  }

  isSavingPhone(affiliateId: number): boolean {
    return Boolean(this.savingPhoneIds()[affiliateId]);
  }

  getRowError(affiliateId: number): string | null {
    return this.rowErrors()[affiliateId] ?? null;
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

  savePhone(row: AffiliateRecordItem): void {
    const rawValue = this.getPhoneDraft(row.id).trim();
    if (!rawValue) {
      this.rowErrors.update((current) => ({
        ...current,
        [row.id]: 'Escribe un teléfono o "S/D".',
      }));
      return;
    }

    if (this.isSavingPhone(row.id)) {
      return;
    }

    this.savingPhoneIds.update((current) => ({ ...current, [row.id]: true }));
    this.rowErrors.update((current) => {
      const next = { ...current };
      delete next[row.id];
      return next;
    });
    this.feedbackMessage.set(null);

    this.batchService
      .updateAffiliatePhone(row.id, rawValue)
      .pipe(
        finalize(() => {
          this.savingPhoneIds.update((current) => {
            const next = { ...current };
            delete next[row.id];
            return next;
          });
        })
      )
      .subscribe({
        next: (response) => {
          this.counts.set(response.counts);
          this.phoneDrafts.update((current) => {
            const next = { ...current };
            delete next[row.id];
            return next;
          });
          if (this.focusedRowId() === row.id) {
            this.focusedRowId.set(null);
          }

          if (this.selectedRecord()?.id === row.id) {
            this.selectedRecord.set(response.affiliate);
          }

          const destination =
            response.affiliate.phoneStatus === 'SIN_TELEFONO_NI_URL'
              ? 'Sin teléfono ni URL'
              : 'Con teléfono';
          this.feedbackMessage.set(
            `Registro ID ${row.rowNumber} movido a «${destination}».`
          );
          setTimeout(() => this.feedbackMessage.set(null), 3500);

          // Recargar página actual para reflejar el filtro y ordenamiento
          const currentPage = this.pagination()?.page ?? 1;
          this.loadRecords(currentPage, false);
        },
        error: (err: unknown) => {
          const message =
            err instanceof HttpErrorResponse &&
            typeof err.error?.message === 'string'
              ? err.error.message
              : 'No se pudo guardar el teléfono.';
          this.rowErrors.update((current) => ({
            ...current,
            [row.id]: message,
          }));
        },
      });
  }

  onRowClick(row: AffiliateRecordItem, event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest('input, textarea, a, button, label')
    ) {
      return;
    }
    this.openDetail(row);
  }

  async copyDetailCurpLink(url: string | null): Promise<void> {
    if (!url) {
      return;
    }
    const ok = await copyToClipboard(url);
    if (!ok) {
      return;
    }
    this.detailUrlCopied.set(true);
    if (this.detailCopiedTimer) {
      clearTimeout(this.detailCopiedTimer);
    }
    this.detailCopiedTimer = setTimeout(() => {
      this.detailUrlCopied.set(false);
      this.detailCopiedTimer = null;
    }, 2000);
  }

  private resetDetailCopiedState(): void {
    if (this.detailCopiedTimer) {
      clearTimeout(this.detailCopiedTimer);
      this.detailCopiedTimer = null;
    }
    this.detailUrlCopied.set(false);
  }

  openDetail(row: AffiliateRecordItem): void {
    this.selectedRecord.set(row);
    this.cancelEditLoanAmount();
    this.resetDetailCopiedState();
  }

  closeDetail(): void {
    this.selectedRecord.set(null);
    this.cancelEditLoanAmount();
    this.resetDetailCopiedState();
  }

  startEditLoanAmount(loan: LoanItem): void {
    this.editingLoanId.set(loan.id);
    this.loanAmountDraft.set(
      loan.importePrestamo !== null ? loan.importePrestamo.toFixed(2) : ''
    );
    this.loanAmountError.set(null);
  }

  cancelEditLoanAmount(): void {
    this.editingLoanId.set(null);
    this.loanAmountDraft.set('');
    this.loanAmountError.set(null);
  }

  saveLoanAmount(loan: LoanItem): void {
    if (this.savingLoanId() === loan.id) {
      return;
    }

    const trimmedDraft = this.loanAmountDraft().trim();
    let parsed: number | null = null;
    if (trimmedDraft !== '') {
      parsed = this.parseCurrencyInput(trimmedDraft);
      if (parsed === null || parsed < 0) {
        this.loanAmountError.set('Ingresa un importe numérico válido (>= 0) o deja vacío.');
        return;
      }
    }

    this.savingLoanId.set(loan.id);
    this.loanAmountError.set(null);

    this.batchService
      .updateLoanImporte(loan.id, parsed)
      .pipe(finalize(() => this.savingLoanId.set(null)))
      .subscribe({
        next: (updatedLoan) => {
          // Actualizar en el panel lateral
          const currentDetail = this.selectedRecord();
          if (currentDetail && currentDetail.id === updatedLoan.affiliateId) {
            this.selectedRecord.set({
              ...currentDetail,
              loans: currentDetail.loans.map((item) =>
                item.id === updatedLoan.id
                  ? { ...item, importePrestamo: updatedLoan.importePrestamo }
                  : item
              ),
            });
          }

          // Actualizar también en la lista en memoria
          this.records.update((list) =>
            list.map((record) =>
              record.id === updatedLoan.affiliateId
                ? {
                    ...record,
                    loans: record.loans.map((item) =>
                      item.id === updatedLoan.id
                        ? { ...item, importePrestamo: updatedLoan.importePrestamo }
                        : item
                    ),
                  }
                : record
            )
          );

          this.cancelEditLoanAmount();
        },
        error: (err: unknown) => {
          const message =
            err instanceof HttpErrorResponse &&
            typeof err.error?.message === 'string'
              ? err.error.message
              : 'No se pudo actualizar el importe del préstamo.';
          this.loanAmountError.set(message);
        },
      });
  }

  private parseCurrencyInput(raw: string): number | null {
    const cleaned = raw.trim().replace(/[$\s]/g, '');
    if (!cleaned) {
      return null;
    }

    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    let normalized = cleaned;

    if (lastDot !== -1 && lastComma !== -1) {
      if (lastComma > lastDot) {
        normalized = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        normalized = cleaned.replace(/,/g, '');
      }
    } else if (lastComma !== -1) {
      const digitsAfter = cleaned.length - lastComma - 1;
      normalized =
        digitsAfter <= 2
          ? cleaned.replace(',', '.')
          : cleaned.replace(/,/g, '');
    }

    if (!/^\d+(\.\d+)?$/.test(normalized)) {
      return null;
    }

    const value = Number.parseFloat(normalized);
    return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
  }

  goToPage(page: number): void {
    const meta = this.pagination();
    if (!meta || page < 1 || page > meta.totalPages || page === meta.page) {
      return;
    }
    this.loadRecords(page);
  }

  private loadRecords(page: number, clearSelected = false): void {
    const id = this.batchId();
    if (!id) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);
    if (clearSelected) {
      this.selectedRecord.set(null);
    }

    this.batchService
      .listBatchRecords({
        batchId: id,
        search: this.appliedSearch(),
        filter: this.activeFilter(),
        page,
        limit: PAGE_SIZE,
      })
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: (response) => {
          this.records.set(response.items);
          this.counts.set(response.counts);
          this.pagination.set(response.pagination);

          // Si el usuario quedó en una página vacía tras mover el último registro, volver a la anterior
          if (
            response.items.length === 0 &&
            response.pagination.totalItems > 0 &&
            page > response.pagination.totalPages
          ) {
            this.loadRecords(response.pagination.totalPages);
          }
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 0) {
            this.errorMessage.set(
              'No se pudo conectar con el servidor backend.'
            );
            return;
          }
          this.errorMessage.set(
            'Ocurrió un error al cargar los registros del lote.'
          );
        },
      });
  }
}
