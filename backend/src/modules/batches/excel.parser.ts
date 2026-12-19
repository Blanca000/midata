import ExcelJS from 'exceljs';
import { HttpError } from '../../middlewares/error.middleware';

export interface ParsedAffiliateRow {
  nss: string;
  curp: string | null;
  apellidoPaterno: string | null;
  apellidoMaterno: string | null;
  nombre: string | null;
}

type ColumnKey =
  | 'nss'
  | 'curp'
  | 'apellidoPaterno'
  | 'apellidoMaterno'
  | 'nombre';

const HEADER_MAP: Record<string, ColumnKey> = {
  nss: 'nss',
  curp: 'curp',
  'apellido paterno': 'apellidoPaterno',
  'apellido materno': 'apellidoMaterno',
  nombre: 'nombre',
};

function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function cellValueToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : String(value).trim();
  }

  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('').trim();
    }
    if ('result' in value && value.result !== undefined && value.result !== null) {
      return cellValueToString(value.result as ExcelJS.CellValue);
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
  }

  return String(value).trim();
}

export function normalizeNss(raw: string): string {
  const cleaned = raw.replace(/[\s\-/]/g, '');
  if (!cleaned) {
    return '';
  }
  return cleaned.length < 11 ? cleaned.padStart(11, '0') : cleaned;
}

export async function parseAffiliatesFromExcel(
  buffer: Buffer
): Promise<ParsedAffiliateRow[]> {
  const workbook = new ExcelJS.Workbook();

  try {
    // Load buffer cleanly across Node 26 / ExcelJS Buffer typing
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new HttpError(
      400,
      'No se pudo leer el archivo Excel. Verifica que sea un archivo .xlsx válido.'
    );
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet || worksheet.rowCount === 0) {
    throw new HttpError(400, 'El archivo Excel no contiene hojas o datos.');
  }

  const headerRow = worksheet.getRow(1);
  const columnIndices: Partial<Record<ColumnKey, number>> = {};

  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const normalized = normalizeHeader(cellValueToString(cell.value));
    const key = HEADER_MAP[normalized];
    if (key && !columnIndices[key]) {
      columnIndices[key] = colNumber;
    }
  });

  if (!columnIndices.nss) {
    throw new HttpError(
      400,
      'No se encontró la columna requerida "NSS" en la primera fila del Excel.'
    );
  }

  const rows: ParsedAffiliateRow[] = [];
  const seenNss = new Map<string, number>();

  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber++) {
    const row = worksheet.getRow(rowNumber);

    const rawNss = cellValueToString(row.getCell(columnIndices.nss).value);
    const curp = columnIndices.curp
      ? cellValueToString(row.getCell(columnIndices.curp).value).toUpperCase() || null
      : null;
    const apellidoPaterno = columnIndices.apellidoPaterno
      ? cellValueToString(row.getCell(columnIndices.apellidoPaterno).value) || null
      : null;
    const apellidoMaterno = columnIndices.apellidoMaterno
      ? cellValueToString(row.getCell(columnIndices.apellidoMaterno).value) || null
      : null;
    const nombre = columnIndices.nombre
      ? cellValueToString(row.getCell(columnIndices.nombre).value) || null
      : null;

    // Saltar filas completamente vacías
    if (!rawNss && !curp && !apellidoPaterno && !apellidoMaterno && !nombre) {
      continue;
    }

    const nss = normalizeNss(rawNss);
    if (!nss) {
      throw new HttpError(
        400,
        `La fila ${rowNumber} no tiene un valor de NSS válido.`
      );
    }

    if (!/^\d{11}$/.test(nss)) {
      throw new HttpError(
        400,
        `El NSS "${rawNss}" en la fila ${rowNumber} debe contener entre 1 y 11 dígitos numéricos.`
      );
    }

    const firstRow = seenNss.get(nss);
    if (firstRow !== undefined) {
      throw new HttpError(
        400,
        `El NSS "${nss}" está duplicado dentro del archivo (filas ${firstRow} y ${rowNumber}).`
      );
    }
    seenNss.set(nss, rowNumber);

    rows.push({
      nss,
      curp,
      apellidoPaterno,
      apellidoMaterno,
      nombre,
    });
  }

  if (rows.length === 0) {
    throw new HttpError(
      400,
      'El archivo Excel no contiene registros válidos después de la fila de encabezados.'
    );
  }

  return rows;
}
