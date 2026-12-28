import * as cheerio from 'cheerio';
import { normalizeText, parseAmount, round2 } from './amount';

export interface ParsedConceptItem {
  grupoFamiliar: string;
  concepto: string;
  componente: string;
  fechaInicial: string;
  fechaFinal: string;
  porcentaje: number;
  dias: number;
  importe: number;
}

export interface ParsedDetalleConcepto {
  liquidezEfectiva: number;
  percepcionesActuales: number;
  capacidadActualPct: number;
  totalConceptoGlobal: number | null;
  concepts: ParsedConceptItem[];
}

const DATE_PAIR_ANCHOR = /(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})/;
const AFTER_DATES_PATTERN =
  /^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(-?\s*\$\s*-?[\d.,]+|-?[\d.,]+)\s*$/;
const TOTAL_AMOUNT_PATTERN = /(-?\s*\$\s*-?[\d.,]+|-?[\d.,]+)\s*$/;

function cleanCell(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseNumberOrZero(raw: string): number {
  const cleaned = raw.replace(/\u00a0/g, ' ').replace(/,/g, '').trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isHeaderLine(normalized: string): boolean {
  return (
    normalized === 'DETALLE CONCEPTO' ||
    normalized.startsWith('GRUPO FAMILIAR') ||
    (normalized.startsWith('CONCEPTO') &&
      (normalized.includes('IMPORTE') || normalized.includes('MONTO')))
  );
}

function parseConceptFromCells(cells: string[]): ParsedConceptItem | null {
  if (cells.length < 8) {
    return null;
  }

  const fechaInicial = cleanCell(cells[3]);
  const fechaFinal = cleanCell(cells[4]);
  if (
    !/^\d{2}\/\d{2}\/\d{4}$/.test(fechaInicial) ||
    !/^\d{2}\/\d{2}\/\d{4}$/.test(fechaFinal)
  ) {
    return null;
  }

  const grupoFamiliar = cleanCell(cells[0]);
  const concepto = cleanCell(cells[1]);
  const componente = cleanCell(cells[2]);
  const porcentaje = parseNumberOrZero(cells[5]);
  const dias = parseNumberOrZero(cells[6]);
  const importe = parseAmount(cells[7]);

  return {
    grupoFamiliar,
    concepto,
    componente,
    fechaInicial,
    fechaFinal,
    porcentaje,
    dias,
    importe,
  };
}

/**
 * Parsea una línea de texto separada por espacios anclando en las dos fechas DD/MM/YYYY
 * y las columnas finales (Componente, fechas, Porcentaje, Dias, Importe), para que
 * nombres de concepto con múltiples espacios/guiones (ej. "007 - A. ASIST. 164-IV O V")
 * nunca se recorten.
 */
function parseConceptFromSpaceLine(line: string): ParsedConceptItem | null {
  const dateMatch = DATE_PAIR_ANCHOR.exec(line);
  if (!dateMatch || dateMatch.index === undefined) {
    return null;
  }

  const fechaInicial = dateMatch[1];
  const fechaFinal = dateMatch[2];
  const beforeDates = line.slice(0, dateMatch.index).trim();
  const afterDates = line.slice(dateMatch.index + dateMatch[0].length).trim();

  const afterMatch = afterDates.match(AFTER_DATES_PATTERN);
  if (!afterMatch) {
    return null;
  }

  // beforeDates: "<grupoFamiliar> <concepto con espacios/guiones> <componente>"
  const firstSpaceIdx = beforeDates.search(/\s/);
  const lastSpaceIdx = beforeDates.search(/\S+$/);
  if (firstSpaceIdx === -1 || lastSpaceIdx <= firstSpaceIdx) {
    return null;
  }

  const grupoFamiliar = beforeDates.slice(0, firstSpaceIdx).trim();
  const componente = beforeDates.slice(lastSpaceIdx).trim();
  const concepto = cleanCell(beforeDates.slice(firstSpaceIdx, lastSpaceIdx));

  if (!grupoFamiliar || !concepto || !componente) {
    return null;
  }

  return {
    grupoFamiliar,
    concepto,
    componente,
    fechaInicial,
    fechaFinal,
    porcentaje: parseNumberOrZero(afterMatch[1]),
    dias: parseNumberOrZero(afterMatch[2]),
    importe: parseAmount(afterMatch[3]),
  };
}

function parseTotalGlobalFromText(line: string): number | null {
  const idx = normalizeText(line).indexOf('TOTAL CONCEPTO GLOBAL');
  if (idx === -1) {
    return null;
  }
  const match = line.match(TOTAL_AMOUNT_PATTERN);
  if (!match) {
    return null;
  }
  return parseAmount(match[1]);
}

function extractRowsFromHtml(html: string): {
  concepts: ParsedConceptItem[];
  totalConceptoGlobal: number | null;
} {
  const $ = cheerio.load(html);
  const concepts: ParsedConceptItem[] = [];
  let totalConceptoGlobal: number | null = null;

  $('tr').each((_idx, tr) => {
    const $tr = $(tr);
    // Ignorar filas contenedoras que tienen tablas anidadas
    if ($tr.find('table').length > 0) {
      return;
    }

    const cells = $tr
      .children('td, th')
      .toArray()
      .map((cell) => cleanCell($(cell).text()));
    if (cells.length === 0) {
      return;
    }

    const joined = cells.join(' ');
    const normalized = normalizeText(joined);

    if (normalized.includes('TOTAL CONCEPTO GLOBAL')) {
      for (let i = cells.length - 1; i >= 0; i--) {
        if (cells[i] && /\d/.test(cells[i])) {
          totalConceptoGlobal = parseAmount(cells[i]);
          break;
        }
      }
      return;
    }

    if (isHeaderLine(normalized)) {
      return;
    }

    const item =
      cells.length >= 8
        ? parseConceptFromCells(cells)
        : parseConceptFromSpaceLine(joined);
    if (item) {
      concepts.push(item);
    }
  });

  return { concepts, totalConceptoGlobal };
}

function extractRowsFromText(text: string): {
  concepts: ParsedConceptItem[];
  totalConceptoGlobal: number | null;
} {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \f\v]+$/g, '').trim())
    .filter(Boolean);

  const concepts: ParsedConceptItem[] = [];
  let totalConceptoGlobal: number | null = null;

  for (const line of lines) {
    const normalized = normalizeText(line);

    if (normalized.includes('TOTAL CONCEPTO GLOBAL')) {
      const parsedTotal = parseTotalGlobalFromText(line);
      if (parsedTotal !== null) {
        totalConceptoGlobal = parsedTotal;
      }
      continue;
    }

    if (isHeaderLine(normalized)) {
      continue;
    }

    let item: ParsedConceptItem | null = null;
    if (line.includes('\t')) {
      const tabCells = line.split('\t').map((cell) => cleanCell(cell));
      item = parseConceptFromCells(tabCells);
    }

    if (!item) {
      item = parseConceptFromSpaceLine(line);
    }

    if (item) {
      concepts.push(item);
    }
  }

  return { concepts, totalConceptoGlobal };
}

export function parseDetalleConcepto(text: string): ParsedDetalleConcepto {
  const looksLikeHtml = /<(?:table|tr|td|th)\b/i.test(text);
  const { concepts, totalConceptoGlobal } = looksLikeHtml
    ? extractRowsFromHtml(text)
    : extractRowsFromText(text);

  let liquidezEfectiva = 0;
  let totalNegativos = 0;

  for (const item of concepts) {
    if (item.importe > 0) {
      // Solo sumar importes positivos con Porcentaje exacto 100 o 15 (incluye 002 - AGUINALDO)
      if (item.porcentaje === 100 || item.porcentaje === 15) {
        liquidezEfectiva += item.importe;
      }
    } else if (item.importe < 0) {
      // Sumar el valor absoluto de TODOS los importes negativos sin importar concepto ni porcentaje
      totalNegativos += Math.abs(item.importe);
    }
  }

  liquidezEfectiva = round2(liquidezEfectiva);
  totalNegativos = round2(totalNegativos);
  const percepcionesActuales = round2(liquidezEfectiva - totalNegativos);

  const capacidadBase30 = liquidezEfectiva * 0.3;
  const capacidadActualPct =
    capacidadBase30 > 0
      ? round2(((capacidadBase30 - totalNegativos) * 100) / capacidadBase30)
      : 0;

  return {
    liquidezEfectiva,
    percepcionesActuales,
    capacidadActualPct,
    totalConceptoGlobal,
    concepts,
  };
}
