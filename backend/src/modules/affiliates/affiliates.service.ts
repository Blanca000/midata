import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { HttpError } from '../../middlewares/error.middleware';
import { PHONE_STATUS } from './status.constants';
import { buildAffiliateLinks } from './url-builder';
import { normalizeMexicanPhone } from './phone';
import { parseDatosSolicitante } from './parsers/datos-solicitante.parser';
import { parseDetalleConcepto } from './parsers/detalle-concepto.parser';
import {
  buildCrmLoanId,
  calculateCrmInstallments,
  formatDateDDMMYYYY,
} from './crm-export';
import { RecordsFilter } from './affiliates.schema';

export interface BatchPhoneCounts {
  todos: number;
  sin_telefono_todos: number;
  pendientes_url: number;
  sin_telefono_url: number;
  con_telefono: number;
}

function toNullableNumber(value: Prisma.Decimal | null): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return Number(value);
}

function formatDateDdMmYyyy(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export async function getBatchPhoneCounts(
  batchId: number
): Promise<BatchPhoneCounts> {
  const [todos, pendientesUrl, sinTelefonoUrl, conTelefono] = await Promise.all([
    prisma.affiliate.count({ where: { batchId } }),
    prisma.affiliate.count({
      where: { batchId, phoneStatus: PHONE_STATUS.PENDIENTE_CON_URL },
    }),
    prisma.affiliate.count({
      where: { batchId, phoneStatus: PHONE_STATUS.SIN_TELEFONO_NI_URL },
    }),
    prisma.affiliate.count({
      where: { batchId, phoneStatus: PHONE_STATUS.CON_TELEFONO },
    }),
  ]);

  return {
    todos,
    sin_telefono_todos: pendientesUrl + sinTelefonoUrl,
    pendientes_url: pendientesUrl,
    sin_telefono_url: sinTelefonoUrl,
    con_telefono: conTelefono,
  };
}

function buildFilterWhere(
  batchId: number,
  filter: RecordsFilter,
  search: string
): Prisma.AffiliateWhereInput {
  const where: Prisma.AffiliateWhereInput = { batchId };

  if (filter === 'sin_telefono_todos') {
    where.phoneStatus = {
      in: [PHONE_STATUS.PENDIENTE_CON_URL, PHONE_STATUS.SIN_TELEFONO_NI_URL],
    };
  } else if (filter === 'pendientes_url') {
    where.phoneStatus = PHONE_STATUS.PENDIENTE_CON_URL;
  } else if (filter === 'sin_telefono_url') {
    where.phoneStatus = PHONE_STATUS.SIN_TELEFONO_NI_URL;
  } else if (filter === 'con_telefono') {
    where.phoneStatus = PHONE_STATUS.CON_TELEFONO;
  }

  const trimmed = search.trim();
  if (trimmed) {
    const orConditions: Prisma.AffiliateWhereInput[] = [
      { nss: { contains: trimmed } },
      { curp: { contains: trimmed } },
      { nombre: { contains: trimmed } },
      { apellidoPaterno: { contains: trimmed } },
      { apellidoMaterno: { contains: trimmed } },
    ];

    const numericId = Number(trimmed);
    if (Number.isInteger(numericId) && numericId > 0) {
      orConditions.push({ rowNumber: numericId });
    }

    // Permitir buscar por palabras del nombre completo (ej. "RUBIO JUAN")
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      orConditions.push({
        AND: tokens.map((token) => ({
          OR: [
            { nombre: { contains: token } },
            { apellidoPaterno: { contains: token } },
            { apellidoMaterno: { contains: token } },
          ],
        })),
      });
    }

    where.OR = orConditions;
  }

  return where;
}

function serializeAffiliateRecord(
  row: Prisma.AffiliateGetPayload<{
    include: { loans: true; conceptDetails: true };
  }>
) {
  const links = buildAffiliateLinks(row, 'afiliado');

  let conceptDetails: Array<{
    grupoFamiliar: string;
    concepto: string;
    componente: string;
    fechaInicial: string;
    fechaFinal: string;
    porcentaje: number;
    dias: number;
    importe: number;
  }> = [];
  let totalConceptoGlobal: number | null =
    row.totalConceptoGlobal !== null && row.totalConceptoGlobal !== undefined
      ? Number(row.totalConceptoGlobal)
      : null;

  if (row.conceptDetails.length > 0) {
    conceptDetails = row.conceptDetails.map((detail) => ({
      grupoFamiliar: String(detail.grupoFamiliar),
      concepto: detail.concepto,
      componente: String(detail.componente),
      fechaInicial: detail.fechaInicial,
      fechaFinal: detail.fechaFinal,
      porcentaje: Number(detail.porcentaje),
      dias: Number(detail.dias),
      importe: Number(detail.importe),
    }));
  } else if (row.rawDetalleConcepto?.trim()) {
    const parsedLegacy = parseDetalleConcepto(row.rawDetalleConcepto);
    conceptDetails = parsedLegacy.concepts.map((item) => ({
      grupoFamiliar: String(item.grupoFamiliar),
      concepto: item.concepto,
      componente: String(item.componente),
      fechaInicial: item.fechaInicial,
      fechaFinal: item.fechaFinal,
      porcentaje: Number(item.porcentaje),
      dias: Number(item.dias),
      importe: Number(item.importe),
    }));
    if (totalConceptoGlobal === null) {
      totalConceptoGlobal =
        parsedLegacy.totalConceptoGlobal !== null
          ? Number(parsedLegacy.totalConceptoGlobal)
          : null;
    }
  }

  return {
    id: row.id,
    batchId: row.batchId,
    rowNumber: row.rowNumber,
    nss: row.nss,
    curp: row.curp,
    apellidoPaterno: row.apellidoPaterno,
    apellidoMaterno: row.apellidoMaterno,
    nombre: row.nombre,
    sexo: row.sexo,
    delegacion: row.delegacion,
    subdelegacion: row.subdelegacion,
    umfControl: row.umfControl,
    direccion: row.direccion,
    colonia: row.colonia,
    cp: row.cp,
    municipio: row.municipio,
    entidad: row.entidad,
    correo: row.correo,
    telefono: row.telefono,
    phoneStatus: row.phoneStatus,
    tipoPension: row.tipoPension,
    solicitudCount: row.solicitudCount,
    liquidezEfectiva: toNullableNumber(row.liquidezEfectiva),
    percepcionesActuales: toNullableNumber(row.percepcionesActuales),
    capacidadActualPct: toNullableNumber(row.capacidadActualPct),
    totalConceptoGlobal,
    conceptDetails,
    afiliadoStatus: row.afiliadoStatus,
    solicitanteStatus: row.solicitanteStatus,
    conceptoStatus: row.conceptoStatus,
    linkNss: links.linkNss,
    linkCurp: links.linkCurp,
    loanCount: row.loans.length,
    loans: row.loans.map((loan) => ({
      id: loan.id,
      financiera: loan.financiera,
      contrato: loan.contrato,
      estado: loan.estado,
      fechaAlta: loan.fechaAlta.toISOString(),
      importePrestamo: toNullableNumber(loan.importePrestamo),
      descuentoMensual: Number(loan.descuentoMensual),
      saldoPendiente: Number(loan.saldoPendiente),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listBatchRecords(params: {
  batchId: number;
  search: string;
  filter: RecordsFilter;
  page: number;
  limit: number;
}) {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id: params.batchId },
    select: { id: true },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  const where = buildFilterWhere(params.batchId, params.filter, params.search);
  const skip = (params.page - 1) * params.limit;

  const [rows, totalItems, counts] = await Promise.all([
    prisma.affiliate.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip,
      take: params.limit,
      include: {
        loans: {
          orderBy: [{ fechaAlta: 'asc' }, { id: 'asc' }],
        },
        conceptDetails: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        },
      },
    }),
    prisma.affiliate.count({ where }),
    getBatchPhoneCounts(params.batchId),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalItems / params.limit));

  return {
    items: rows.map(serializeAffiliateRecord),
    counts,
    pagination: {
      page: params.page,
      limit: params.limit,
      totalItems,
      totalPages,
      hasNextPage: params.page < totalPages,
      hasPrevPage: params.page > 1,
    },
  };
}

export async function getAffiliateDetailById(affiliateId: number) {
  const row = await prisma.affiliate.findUnique({
    where: { id: affiliateId },
    include: {
      loans: {
        orderBy: [{ fechaAlta: 'asc' }, { id: 'asc' }],
      },
      conceptDetails: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!row) {
    throw new HttpError(404, 'Afiliado no encontrado.');
  }

  return serializeAffiliateRecord(row);
}

export async function updateAffiliatePhone(
  affiliateId: number,
  rawPhone: string
) {
  const existing = await prisma.affiliate.findUnique({
    where: { id: affiliateId },
    select: { id: true, batchId: true },
  });

  if (!existing) {
    throw new HttpError(404, 'Afiliado no encontrado.');
  }

  const trimmed = rawPhone.trim();
  const isSinDatos = trimmed.toUpperCase() === 'S/D';

  const updated = await prisma.affiliate.update({
    where: { id: affiliateId },
    data: {
      telefono: isSinDatos ? 'S/D' : trimmed,
      phoneStatus: isSinDatos
        ? PHONE_STATUS.SIN_TELEFONO_NI_URL
        : PHONE_STATUS.CON_TELEFONO,
    },
    include: {
      loans: {
        orderBy: [{ fechaAlta: 'asc' }, { id: 'asc' }],
      },
      conceptDetails: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      },
    },
  });

  const counts = await getBatchPhoneCounts(existing.batchId);

  return {
    affiliate: serializeAffiliateRecord(updated),
    counts,
  };
}

export async function updateLoanImporte(
  loanId: number,
  importePrestamo: number | null
) {
  const existing = await prisma.loan.findUnique({
    where: { id: loanId },
    select: { id: true, affiliateId: true },
  });

  if (!existing) {
    throw new HttpError(404, 'Préstamo no encontrado.');
  }

  const nextValue =
    importePrestamo === null
      ? null
      : new Prisma.Decimal(Number(importePrestamo.toFixed(2)).toFixed(2));
  const updated = await prisma.loan.update({
    where: { id: loanId },
    data: {
      importePrestamo: nextValue,
    },
  });

  return {
    id: updated.id,
    affiliateId: updated.affiliateId,
    financiera: updated.financiera,
    contrato: updated.contrato,
    estado: updated.estado,
    fechaAlta: updated.fechaAlta.toISOString(),
    importePrestamo: toNullableNumber(updated.importePrestamo),
    descuentoMensual: Number(updated.descuentoMensual),
    saldoPendiente: Number(updated.saldoPendiente),
  };
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'exportacion';
}

export interface ExportPersonalData {
  apellidoPaterno: string;
  apellidoMaterno: string;
  nombre: string;
  sexo: string;
}

/**
 * Resuelve en bloque los 4 campos personales desde "Datos del Solicitante" para exportación.
 * - Si ya existen columnas solicitante* (al menos nombre o un apellido), usa ese bloque sin mezclar con Affiliate.
 * - Si están vacías pero existe rawDatosSolicitante (lotes previos), lo parsea al exportar como respaldo.
 * - Si aún no se capturó Datos del Solicitante, devuelve cadenas vacías.
 */
export function resolveExportPersonalData(affiliate: {
  solicitanteApellidoPaterno: string | null;
  solicitanteApellidoMaterno: string | null;
  solicitanteNombre: string | null;
  solicitanteSexo: string | null;
  rawDatosSolicitante: string | null;
}): ExportPersonalData {
  const solPat = affiliate.solicitanteApellidoPaterno?.trim() ?? '';
  const solMat = affiliate.solicitanteApellidoMaterno?.trim() ?? '';
  const solNom = affiliate.solicitanteNombre?.trim() ?? '';
  const solSex = affiliate.solicitanteSexo?.trim() ?? '';

  if (solPat || solMat || solNom) {
    return {
      apellidoPaterno: solPat,
      apellidoMaterno: solMat,
      nombre: solNom,
      sexo: solSex,
    };
  }

  const raw = affiliate.rawDatosSolicitante?.trim() ?? '';
  if (raw) {
    const parsed = parseDatosSolicitante(raw);
    const pPat = parsed.apellidoPaterno?.trim() ?? '';
    const pMat = parsed.apellidoMaterno?.trim() ?? '';
    const pNom = parsed.nombre?.trim() ?? '';
    const pSex = parsed.sexo?.trim() ?? '';

    if (pPat || pMat || pNom) {
      return {
        apellidoPaterno: pPat,
        apellidoMaterno: pMat,
        nombre: pNom,
        sexo: pSex,
      };
    }
  }

  return {
    apellidoPaterno: '',
    apellidoMaterno: '',
    nombre: '',
    sexo: '',
  };
}

export async function exportBatchToExcel(batchId: number): Promise<{
  buffer: Buffer;
  fileName: string;
}> {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id: batchId },
    select: { id: true, name: true },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  const affiliates = await prisma.affiliate.findMany({
    where: { batchId },
    orderBy: [{ rowNumber: 'asc' }],
    include: {
      loans: {
        orderBy: [{ fechaAlta: 'asc' }, { id: 'asc' }],
      },
      conceptDetails: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      },
    },
  });

  const maxLoans = affiliates.reduce(
    (max, affiliate) => Math.max(max, affiliate.loans.length),
    0
  );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portal Financiero MiData';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Afiliados', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers: string[] = [
    'ID',
    'Pensión',
    'Prest.',
    'NSS',
    'CURP',
    'Apellido Paterno',
    'Apellido Materno',
    'Nombre(s)',
    'Sexo',
    'Dirección',
    'Colonia',
    'C.P.',
    'Delegación o Municipio',
    'Estado',
    'Teléfono',
    'Correo electrónico',
  ];

  for (let i = 1; i <= maxLoans; i++) {
    headers.push(
      `PRÉSTAMO ${i} - Financiera`,
      `PRÉSTAMO ${i} - Fecha alta`,
      `PRÉSTAMO ${i} - Importe préstamo`,
      `PRÉSTAMO ${i} - Desc. mensual`,
      `PRÉSTAMO ${i} - Saldo pte.`
    );
  }

  const styleHeaderRow = (row: ExcelJS.Row) => {
    row.height = 24;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF184BA1' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF0F3575' } },
        bottom: { style: 'thin', color: { argb: 'FF0F3575' } },
        left: { style: 'thin', color: { argb: 'FF0F3575' } },
        right: { style: 'thin', color: { argb: 'FF0F3575' } },
      };
    });
  };

  const headerRow = sheet.addRow(headers);
  styleHeaderRow(headerRow);

  const CURRENCY_FMT = '$ #,##0.00';
  const SIGNED_CURRENCY_FMT = '$ #,##0.00;-$ #,##0.00;$ 0.00';

  // Preparar hoja 2: "Detalle concepto" (12 columnas exactas)
  const conceptSheet = workbook.addWorksheet('Detalle concepto', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const conceptHeaders = [
    'CURP',
    'NSS',
    'Nombre completo',
    'Grupo Familiar',
    'Concepto',
    'Componente',
    'Fecha Inicial',
    'Fecha Final',
    'Porcentaje',
    'Dias',
    'Importe',
    'Total Concepto Global',
  ];
  styleHeaderRow(conceptSheet.addRow(conceptHeaders));

  for (const affiliate of affiliates) {
    const personal = resolveExportPersonalData(affiliate);

    const rowValues: Array<string | number | null> = [
      affiliate.rowNumber,
      affiliate.tipoPension ?? '',
      affiliate.loans.length,
      affiliate.nss,
      affiliate.curp ?? '',
      personal.apellidoPaterno,
      personal.apellidoMaterno,
      personal.nombre,
      personal.sexo,
      affiliate.direccion ?? '',
      affiliate.colonia ?? '',
      affiliate.cp ?? '',
      affiliate.municipio ?? '',
      affiliate.entidad ?? '',
      affiliate.telefono ?? '',
      affiliate.correo ?? '',
    ];

    for (let i = 0; i < maxLoans; i++) {
      const loan = affiliate.loans[i];
      if (loan) {
        rowValues.push(
          loan.financiera,
          formatDateDdMmYyyy(loan.fechaAlta),
          toNullableNumber(loan.importePrestamo),
          Number(loan.descuentoMensual),
          Number(loan.saldoPendiente)
        );
      } else {
        rowValues.push('', '', null, null, null);
      }
    }

    const row = sheet.addRow(rowValues);

    // Formato moneda para columnas dinámicas de préstamos (arrancan en columna 17)
    for (let i = 0; i < maxLoans; i++) {
      const baseCol = 17 + i * 5;
      const loan = affiliate.loans[i];
      if (loan) {
        row.getCell(baseCol + 2).numFmt = CURRENCY_FMT;
        row.getCell(baseCol + 3).numFmt = CURRENCY_FMT;
        row.getCell(baseCol + 4).numFmt = CURRENCY_FMT;
      }
    }

    // Preservar NSS y C.P. como texto
    row.getCell(4).numFmt = '@';
    row.getCell(12).numFmt = '@';

    // Poblar hoja 2: usar ConceptDetail estructurado o respaldar parseando rawDetalleConcepto al vuelo
    let conceptItems: Array<{
      grupoFamiliar: string;
      concepto: string;
      componente: string;
      fechaInicial: string;
      fechaFinal: string;
      porcentaje: number;
      dias: number;
      importe: number;
    }> = [];
    let totalConceptoGlobal: number | null =
      affiliate.totalConceptoGlobal !== null &&
      affiliate.totalConceptoGlobal !== undefined
        ? Number(affiliate.totalConceptoGlobal)
        : null;

    if (affiliate.conceptDetails.length > 0) {
      conceptItems = affiliate.conceptDetails.map((detail) => ({
        grupoFamiliar: detail.grupoFamiliar,
        concepto: detail.concepto,
        componente: detail.componente,
        fechaInicial: detail.fechaInicial,
        fechaFinal: detail.fechaFinal,
        porcentaje: Number(detail.porcentaje),
        dias: Number(detail.dias),
        importe: Number(detail.importe),
      }));
    } else if (affiliate.rawDetalleConcepto?.trim()) {
      const parsedLegacy = parseDetalleConcepto(affiliate.rawDetalleConcepto);
      conceptItems = parsedLegacy.concepts;
      if (totalConceptoGlobal === null) {
        totalConceptoGlobal = parsedLegacy.totalConceptoGlobal;
      }
    }

    if (conceptItems.length > 0) {
      const fullName = [
        personal.apellidoPaterno,
        personal.apellidoMaterno,
        personal.nombre,
      ]
        .map((part) => part.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' ');
      const curpText = affiliate.curp?.trim() ?? '';
      const nssText = affiliate.nss.trim();

      for (const item of conceptItems) {
        const conceptRow = conceptSheet.addRow([
          curpText,
          nssText,
          fullName,
          String(item.grupoFamiliar),
          item.concepto,
          String(item.componente),
          item.fechaInicial,
          item.fechaFinal,
          Number(item.porcentaje),
          Number(item.dias),
          Number(item.importe),
          totalConceptoGlobal !== null ? Number(totalConceptoGlobal) : null,
        ]);

        // Texto estricto para preservar ceros a la izquierda
        conceptRow.getCell(1).numFmt = '@';
        conceptRow.getCell(2).numFmt = '@';
        conceptRow.getCell(4).numFmt = '@';
        conceptRow.getCell(6).numFmt = '@';
        conceptRow.getCell(7).numFmt = '@';
        conceptRow.getCell(8).numFmt = '@';

        // Números reales en Excel para permitir sumas y filtros
        conceptRow.getCell(9).numFmt = 'General';
        conceptRow.getCell(10).numFmt = 'General';
        conceptRow.getCell(11).numFmt = SIGNED_CURRENCY_FMT;
        if (totalConceptoGlobal !== null) {
          conceptRow.getCell(12).numFmt = SIGNED_CURRENCY_FMT;
        }
      }
    }
  }

  // Ajustar ancho de columnas automáticamente (Hoja 1)
  sheet.columns.forEach((column, idx) => {
    const headerLength = headers[idx]?.length ?? 12;
    let maxLen = Math.min(Math.max(headerLength + 2, 10), 42);
    if (idx === 0 || idx === 2) {
      maxLen = 8;
    } else if (idx === 3) {
      maxLen = 14;
    } else if (idx === 4) {
      maxLen = 22;
    } else if (idx === 9) {
      maxLen = 30;
    } else if (idx >= 16) {
      const offset = (idx - 16) % 5;
      maxLen = offset === 0 ? 30 : offset === 1 ? 14 : 18;
    }
    column.width = maxLen;
  });

  // Anchos de columnas (Hoja 2: "Detalle concepto")
  conceptSheet.columns = [
    { width: 22 }, // CURP
    { width: 14 }, // NSS
    { width: 34 }, // Nombre completo
    { width: 16 }, // Grupo Familiar
    { width: 32 }, // Concepto
    { width: 13 }, // Componente
    { width: 14 }, // Fecha Inicial
    { width: 14 }, // Fecha Final
    { width: 12 }, // Porcentaje
    { width: 10 }, // Dias
    { width: 16 }, // Importe
    { width: 22 }, // Total Concepto Global
  ];

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileName = `${sanitizeFileName(batch.name)}_export.xlsx`;

  return { buffer, fileName };
}

export async function exportBatchContactsToExcel(batchId: number): Promise<{
  buffer: Buffer;
  fileName: string;
}> {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id: batchId },
    select: { id: true, name: true },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  const affiliates = await prisma.affiliate.findMany({
    where: {
      batchId,
      telefono: { not: null },
      phoneStatus: { not: PHONE_STATUS.SIN_TELEFONO_NI_URL },
    },
    orderBy: [{ rowNumber: 'asc' }],
    select: {
      curp: true,
      solicitanteApellidoPaterno: true,
      solicitanteApellidoMaterno: true,
      solicitanteNombre: true,
      solicitanteSexo: true,
      rawDatosSolicitante: true,
      telefono: true,
    },
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portal Financiero MiData';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Contactos', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'CURP', key: 'curp', width: 24, style: { numFmt: '@' } },
    { header: 'Name', key: 'name', width: 42 },
    { header: 'Phone', key: 'phone', width: 18, style: { numFmt: '@' } },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF184BA1' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F3575' } },
      bottom: { style: 'thin', color: { argb: 'FF0F3575' } },
      left: { style: 'thin', color: { argb: 'FF0F3575' } },
      right: { style: 'thin', color: { argb: 'FF0F3575' } },
    };
  });

  for (const affiliate of affiliates) {
    const normalizedPhone = normalizeMexicanPhone(affiliate.telefono);
    if (!normalizedPhone) {
      continue;
    }

    const personal = resolveExportPersonalData(affiliate);
    const fullName = [
      personal.apellidoPaterno,
      personal.apellidoMaterno,
      personal.nombre,
    ]
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' ');

    const row = sheet.addRow({
      curp: affiliate.curp?.trim() ?? '',
      name: fullName,
      phone: String(normalizedPhone),
    });
    row.getCell(1).numFmt = '@';
    const phoneCell = row.getCell(3);
    phoneCell.value = String(normalizedPhone);
    phoneCell.numFmt = '@';
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileName = `${sanitizeFileName(batch.name)}_contactos.xlsx`;

  return { buffer, fileName };
}

export async function exportBatchCrmToExcel(batchId: number): Promise<{
  buffer: Buffer;
  fileName: string;
}> {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id: batchId },
    select: { id: true, name: true },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  const affiliates = await prisma.affiliate.findMany({
    where: { batchId },
    orderBy: [{ rowNumber: 'asc' }],
    select: {
      nss: true,
      loans: {
        orderBy: [{ id: 'asc' }],
        select: {
          financiera: true,
          fechaAlta: true,
          importePrestamo: true,
          descuentoMensual: true,
          saldoPendiente: true,
        },
      },
    },
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portal Financiero MiData';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Hoja1', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers = [
    'id',
    'nss',
    'institution',
    'date',
    'amount',
    'deduote',
    'pending',
    'installments',
  ];

  const headerRow = sheet.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF184BA1' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F3575' } },
      bottom: { style: 'thin', color: { argb: 'FF0F3575' } },
      left: { style: 'thin', color: { argb: 'FF0F3575' } },
      right: { style: 'thin', color: { argb: 'FF0F3575' } },
    };
  });

  let excelRowNumber = 2;

  for (const affiliate of affiliates) {
    if (affiliate.loans.length === 0) {
      continue;
    }

    const nss11 = affiliate.nss.trim().padStart(11, '0');

    for (const loan of affiliate.loans) {
      const amount = toNullableNumber(loan.importePrestamo);
      const deduote = Number(loan.descuentoMensual);
      const pending = Number(loan.saldoPendiente);
      const crmId = buildCrmLoanId(nss11, loan.fechaAlta, amount);
      const formattedDate = formatDateDDMMYYYY(loan.fechaAlta);
      const installmentsResult = calculateCrmInstallments(amount, deduote);

      const installmentsCell: ExcelJS.CellFormulaValue = {
        formula: `IF(AND(ISNUMBER(E${excelRowNumber}),F${excelRowNumber}>0),ROUND(E${excelRowNumber}*1.8/F${excelRowNumber},0),"")`,
        ...(installmentsResult !== null ? { result: installmentsResult } : {}),
      };

      const row = sheet.addRow([
        crmId,
        nss11,
        loan.financiera,
        formattedDate,
        amount,
        deduote,
        pending,
        installmentsCell,
      ]);

      // Texto estricto para preservar ceros a la izquierda y formato DD/MM/YYYY
      row.getCell(1).numFmt = '@';
      row.getCell(2).numFmt = '@';
      row.getCell(4).numFmt = '@';

      // Numérico puro General (sin símbolo de moneda)
      row.getCell(5).numFmt = 'General';
      row.getCell(6).numFmt = 'General';
      row.getCell(7).numFmt = 'General';
      row.getCell(8).numFmt = 'General';

      excelRowNumber++;
    }
  }

  sheet.columns = [
    { width: 28 },
    { width: 14 },
    { width: 40 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
  ];

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileName = `${sanitizeFileName(batch.name)}_crm.xlsx`;

  return { buffer, fileName };
}
