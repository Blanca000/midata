import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { API_CONFIG } from '../config/api.config';
import {
  BatchDetail,
  BatchSummary,
  CaptureEntryPayload,
  CaptureSaveResponse,
  CaptureStep,
  LoanItem,
  PaginatedAffiliatesResponse,
  PaginatedRecordsResponse,
  RecordsFilter,
  UpdatePhoneResponse,
} from '../models/batch.model';

@Injectable({ providedIn: 'root' })
export class BatchService {
  private readonly http = inject(HttpClient);

  listBatches() {
    return this.http.get<BatchSummary[]>(`${API_CONFIG.baseUrl}/batches`);
  }

  getBatchById(batchId: number) {
    return this.http.get<BatchDetail>(
      `${API_CONFIG.baseUrl}/batches/${batchId}`
    );
  }

  deleteBatch(batchId: number) {
    return this.http.delete<{ message: string; deletedId: number }>(
      `${API_CONFIG.baseUrl}/batches/${batchId}`
    );
  }

  uploadBatch(file: File, name?: string) {
    const formData = new FormData();
    formData.append('file', file);
    if (name?.trim()) {
      formData.append('name', name.trim());
    }
    return this.http.post<BatchDetail>(
      `${API_CONFIG.baseUrl}/batches/upload`,
      formData
    );
  }

  listBatchAffiliates(
    batchId: number,
    page = 1,
    limit = 20,
    step: CaptureStep = 'afiliado'
  ) {
    const params = new HttpParams()
      .set('page', String(page))
      .set('limit', String(limit))
      .set('step', step);

    return this.http.get<PaginatedAffiliatesResponse>(
      `${API_CONFIG.baseUrl}/batches/${batchId}/affiliates`,
      { params }
    );
  }

  saveCapturePage(
    batchId: number,
    step: CaptureStep,
    entries: CaptureEntryPayload[]
  ) {
    return this.http.post<CaptureSaveResponse>(
      `${API_CONFIG.baseUrl}/batches/${batchId}/capture/${step}`,
      entries
    );
  }

  listBatchRecords(params: {
    batchId: number;
    search?: string;
    filter?: RecordsFilter;
    page?: number;
    limit?: number;
  }) {
    let httpParams = new HttpParams()
      .set('page', String(params.page ?? 1))
      .set('limit', String(params.limit ?? 20))
      .set('filter', params.filter ?? 'todos');

    const trimmedSearch = params.search?.trim();
    if (trimmedSearch) {
      httpParams = httpParams.set('search', trimmedSearch);
    }

    return this.http.get<PaginatedRecordsResponse>(
      `${API_CONFIG.baseUrl}/batches/${params.batchId}/records`,
      { params: httpParams }
    );
  }

  updateAffiliatePhone(affiliateId: number, telefono: string) {
    return this.http.patch<UpdatePhoneResponse>(
      `${API_CONFIG.baseUrl}/affiliates/${affiliateId}/phone`,
      { telefono }
    );
  }

  updateLoanImporte(loanId: number, importePrestamo: number | null) {
    return this.http.patch<LoanItem & { affiliateId: number }>(
      `${API_CONFIG.baseUrl}/affiliates/loans/${loanId}`,
      { importePrestamo }
    );
  }

  exportBatchExcel(batchId: number, type: 'full' | 'contacts' | 'crm' = 'full') {
    const params = new HttpParams().set('type', type);
    return this.http.get(`${API_CONFIG.baseUrl}/batches/${batchId}/export`, {
      params,
      observe: 'response',
      responseType: 'blob',
    });
  }
}
