export type CaptureStep = 'afiliado' | 'solicitante' | 'concepto';

export type PhoneStatus =
  | 'CON_TELEFONO'
  | 'PENDIENTE_CON_URL'
  | 'SIN_TELEFONO_NI_URL';

export type RecordStatus = 'PENDIENTE' | 'PROCESADO' | 'SIN_DATOS';

export type RecordsFilter =
  | 'todos'
  | 'sin_telefono_todos'
  | 'pendientes_url'
  | 'sin_telefono_url'
  | 'con_telefono';

export interface BatchSummary {
  id: number;
  name: string;
  fileName: string;
  totalRecords: number;
  pendingPhones: number;
  createdAt: string;
  updatedAt: string;
}

export interface BatchDetail {
  id: number;
  name: string;
  fileName: string;
  totalRecords: number;
  createdAt: string;
  updatedAt: string;
}

export interface AffiliatePreviewItem {
  id: number;
  batchId: number;
  rowNumber: number;
  nss: string;
  curp: string | null;
  apellidoPaterno: string | null;
  apellidoMaterno: string | null;
  nombre: string | null;
  phoneStatus: PhoneStatus;
  afiliadoStatus: RecordStatus;
  solicitanteStatus: RecordStatus;
  conceptoStatus: RecordStatus;
  hasRawData: boolean;
  linkNss: string | null;
  linkCurp: string | null;
  createdAt: string;
}

export interface LoanItem {
  id: number;
  financiera: string;
  contrato: string;
  estado: string;
  fechaAlta: string;
  importePrestamo: number | null;
  descuentoMensual: number;
  saldoPendiente: number;
}

export interface ConceptDetailItem {
  grupoFamiliar: string;
  concepto: string;
  componente: string;
  fechaInicial: string;
  fechaFinal: string;
  porcentaje: number;
  dias: number;
  importe: number;
}

export interface AffiliateRecordItem {
  id: number;
  batchId: number;
  rowNumber: number;
  nss: string;
  curp: string | null;
  apellidoPaterno: string | null;
  apellidoMaterno: string | null;
  nombre: string | null;
  sexo: string | null;
  delegacion: string | null;
  subdelegacion: string | null;
  umfControl: string | null;
  direccion: string | null;
  colonia: string | null;
  cp: string | null;
  municipio: string | null;
  entidad: string | null;
  correo: string | null;
  telefono: string | null;
  phoneStatus: PhoneStatus;
  tipoPension: string | null;
  solicitudCount: number;
  liquidezEfectiva: number | null;
  percepcionesActuales: number | null;
  capacidadActualPct: number | null;
  totalConceptoGlobal: number | null;
  conceptDetails: ConceptDetailItem[];
  afiliadoStatus: RecordStatus;
  solicitanteStatus: RecordStatus;
  conceptoStatus: RecordStatus;
  linkNss: string | null;
  linkCurp: string | null;
  loanCount: number;
  loans: LoanItem[];
  createdAt: string;
  updatedAt: string;
}

export interface BatchPhoneCounts {
  todos: number;
  sin_telefono_todos: number;
  pendientes_url: number;
  sin_telefono_url: number;
  con_telefono: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedAffiliatesResponse {
  items: AffiliatePreviewItem[];
  pagination: PaginationMeta;
}

export interface PaginatedRecordsResponse {
  items: AffiliateRecordItem[];
  counts: BatchPhoneCounts;
  pagination: PaginationMeta;
}

export interface UpdatePhoneResponse {
  affiliate: AffiliateRecordItem;
  counts: BatchPhoneCounts;
}

export interface CaptureEntryPayload {
  affiliateId: number;
  rawText: string;
}

export interface CaptureConflict {
  affiliateId: number;
  reason: string;
}

export interface CaptureSaveResponse {
  savedCount: number;
  createdCount?: number;
  updatedCount?: number;
  ignoredEmptyCount: number;
  savedIds: number[];
  message: string;
}

export interface CaptureConflictResponse {
  message: string;
  conflicts: CaptureConflict[];
}
