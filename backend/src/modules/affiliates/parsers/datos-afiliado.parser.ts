import * as cheerio from 'cheerio';
import {
  PHONE_STATUS,
  PhoneStatus,
  RECORD_STATUS,
  RecordStatus,
} from '../status.constants';
import { normalizeText, parseAmount } from './amount';

export interface ParsedLoan {
  financiera: string;
  contrato: string;
  estado: string;
  fechaAlta: Date;
  importePrestamo: number | null;
  descuentoMensual: number;
  saldoPendiente: number;
}

export interface ParsedDatosAfiliado {
  nss: string | null;
  apellidoPaterno: string | null;
  apellidoMaterno: string | null;
  nombre: string | null;
  sexo: string | null;
  curp: string | null;
  delegacion: string | null;
  subdelegacion: string | null;
  solicitudCount: number;
  firstIdSolicitud: string | null;
  tipoPension: string | null;
  latestIdPago: string | null;
  latestIdPeriodo: string | null;
  latestIdGrupoFamiliar: string | null;
  solicitanteStatus: RecordStatus | null;
  conceptoStatus: RecordStatus | null;
  phoneStatus: PhoneStatus | null;
  telefono: string | null;
  loans: ParsedLoan[];
}

const VALID_LOAN_STATES = new Set([
  'PRESTAMO EN RECUPERACION',
  'PRESTAMO OTORGADO',
]);

/**
 * Decode Buffer or string handling ISO-8859-1 (Latin-1) HTML safely.
 */
export function decodeLatin1OrUtf8(input: string | Buffer): string {
  if (typeof input === 'string') {
    return input;
  }
  const asUtf8 = input.toString('utf8');
  if (asUtf8.includes('\uFFFD')) {
    return input.toString('latin1');
  }
  return asUtf8;
}

function cleanCellText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanTipoPension(raw: string): string | null {
  const cleaned = cleanCellText(raw);
  if (!cleaned || /^[-–—]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function extractNormalizedHeaderText($: cheerio.CheerioAPI, cell: any): string {
  const rawHtml = $(cell).html() ?? '';
  const withSpaces = rawHtml.replace(/<br\s*\/?>/gi, ' ');
  return normalizeText(cheerio.load(`<span>${withSpaces}</span>`).text());
}

function normalizeNss(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-/]/g, '');
  if (!cleaned || !/^\d+$/.test(cleaned)) {
    return null;
  }
  return cleaned.length < 11 ? cleaned.padStart(11, '0') : cleaned;
}

/**
 * Normaliza un NSS proveniente de una celda visible "XXXXXXXXXX/D".
 * Si SISTRAP truncó el penúltimo dígito (9 dígitos antes de "/"), no se rellena con "0"
 * porque produciría un NSS corrupto (ej. "338162836/5" -> "03381628365").
 */
function normalizeVisibleNss(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{1,9}\/\d$/.test(trimmed)) {
    return null;
  }
  const normalized = normalizeNss(trimmed);
  return normalized && normalized.length === 11 ? normalized : null;
}

function parseDdMmYyyy(raw: string): Date | null {
  const match = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function parseDateKeyDdMmYyyy(raw: string): number | null {
  const date = parseDdMmYyyy(raw);
  if (!date) {
    return null;
  }
  return (
    date.getUTCFullYear() * 10000 +
    (date.getUTCMonth() + 1) * 100 +
    date.getUTCDate()
  );
}

interface SolicitudCandidate {
  idSolicitud: string;
  numericId: number;
  dateKey: number | null;
  tipoPension: string | null;
}

function extractIdSolicitudFromRow(
  $: cheerio.CheerioAPI,
  $row: cheerio.Cheerio<any>,
  cells: any[]
): string | null {
  const onclickEl = $row.is('[onclick*="detalleSolicitudesPension"]')
    ? $row
    : $row.find('[onclick*="detalleSolicitudesPension"]').first();

  if (onclickEl.length > 0) {
    const onclickAttr = onclickEl.attr('onclick') ?? '';
    const match = onclickAttr.match(
      /detalleSolicitudesPension\s*\(\s*['"]([^'"]*)['"]\s*\)/i
    );
    const idFromOnClick = match?.[1]?.trim() ?? '';
    if (idFromOnClick) {
      return idFromOnClick;
    }
  }

  if (cells.length > 0) {
    const firstCellText = cleanCellText($(cells[0]).text());
    if (firstCellText && /^[A-Za-z0-9-]+$/.test(firstCellText)) {
      return firstCellText;
    }
  }

  return null;
}

function selectMostRecentSolicitud($: cheerio.CheerioAPI): {
  solicitudCount: number;
  selectedIdSolicitud: string | null;
  selectedTipoPension: string | null;
} {
  const candidates: SolicitudCandidate[] = [];
  const $solContainer = $('#solsPensionLabel');

  if ($solContainer.length > 0) {
    const $innerTables = $solContainer
      .find('table')
      .filter((_idx, tbl) => $(tbl).find('table').length === 0);

    $innerTables.each((_idx, tbl) => {
      const $tbl = $(tbl);
      const rows = $tbl.find('tr').toArray();
      if (rows.length === 0) {
        return;
      }

      let tipoPensionColIdx = 3; // Columna 4 ("Tipo de Pensión", índice base 0 = 3)
      let dateColIdx = 6; // Columna 7 ("Fecha de Solicitud", índice base 0 = 6)
      let startRowIdx = 0;

      // Detectar fila de encabezado y confirmar índices (reemplazando <br> por espacio antes de leer texto)
      for (let r = 0; r < Math.min(rows.length, 3); r++) {
        const headerCells = $(rows[r]).children('th, td').toArray();
        let foundHeader = false;
        headerCells.forEach((cell, colIdx) => {
          const text = extractNormalizedHeaderText($, cell);
          if (text.includes('FECHA DE SOLICITUD')) {
            dateColIdx = colIdx;
            foundHeader = true;
          } else if (
            text.includes('TIPO DE PENSION') ||
            text === 'TIPO PENSION'
          ) {
            tipoPensionColIdx = colIdx;
            foundHeader = true;
          } else if (
            text.includes('NUMERO DE SOLICITUD') ||
            text.includes('VER DETALLE')
          ) {
            foundHeader = true;
          }
        });
        if (foundHeader) {
          startRowIdx = r + 1;
          break;
        }
      }

      // Si no se detectó encabezado explícito pero la primera fila solo tiene <th>, omitirla
      if (
        startRowIdx === 0 &&
        rows.length > 0 &&
        $(rows[0]).children('th').length > 0 &&
        $(rows[0]).children('td').length === 0
      ) {
        startRowIdx = 1;
      }

      for (let r = startRowIdx; r < rows.length; r++) {
        const $row = $(rows[r]);
        const cells = $row.children('td, th').toArray();
        if (cells.length === 0) {
          continue;
        }

        const idSolicitud = extractIdSolicitudFromRow($, $row, cells);
        if (!idSolicitud) {
          continue;
        }

        const rawTipoPension =
          tipoPensionColIdx < cells.length ? $(cells[tipoPensionColIdx]).text() : '';
        const tipoPension = cleanTipoPension(rawTipoPension);

        const rawDate =
          dateColIdx < cells.length ? cleanCellText($(cells[dateColIdx]).text()) : '';
        const dateKey = rawDate ? parseDateKeyDdMmYyyy(rawDate) : null;
        const numericId = /^\d+$/.test(idSolicitud) ? Number(idSolicitud) : -1;

        candidates.push({ idSolicitud, numericId, dateKey, tipoPension });
      }
    });
  } else {
    // Respaldo para fragmentos HTML sin contenedor div#solsPensionLabel
    const solicitudElements = $('[onclick*="detalleSolicitudesPension"]');
    const seenRows = new Set<any>();

    solicitudElements.each((_idx, el) => {
      const $el = $(el);
      const $row = $el.closest('tr');
      const rowNode = $row.get(0);
      if (rowNode && seenRows.has(rowNode)) {
        return;
      }
      if (rowNode) {
        seenRows.add(rowNode);
      }

      const cells = $row.length > 0 ? $row.children('td, th').toArray() : [];
      const onclickAttr = $el.attr('onclick') ?? '';
      const match = onclickAttr.match(
        /detalleSolicitudesPension\s*\(\s*['"]([^'"]*)['"]\s*\)/i
      );
      const idSolicitud =
        match?.[1]?.trim() ||
        ($row.length > 0 ? extractIdSolicitudFromRow($, $row, cells) : null);

      if (!idSolicitud) {
        return;
      }

      const rawTipoPension = cells.length > 3 ? $(cells[3]).text() : '';
      const tipoPension = cleanTipoPension(rawTipoPension);

      const rawDate =
        cells.length > 6 ? cleanCellText($(cells[6]).text()) : '';
      const dateKey = rawDate ? parseDateKeyDdMmYyyy(rawDate) : null;
      const numericId = /^\d+$/.test(idSolicitud) ? Number(idSolicitud) : -1;

      candidates.push({ idSolicitud, numericId, dateKey, tipoPension });
    });
  }

  if (candidates.length === 0) {
    return {
      solicitudCount: 0,
      selectedIdSolicitud: null,
      selectedTipoPension: null,
    };
  }

  const withValidDate = candidates.filter((item) => item.dateKey !== null);
  const pool = withValidDate.length > 0 ? withValidDate : candidates;

  pool.sort((a, b) => {
    if (withValidDate.length > 0) {
      const dateDiff = (b.dateKey ?? 0) - (a.dateKey ?? 0);
      if (dateDiff !== 0) {
        return dateDiff;
      }
    }
    return b.numericId - a.numericId;
  });

  return {
    solicitudCount: candidates.length,
    selectedIdSolicitud: pool[0].idSolicitud,
    selectedTipoPension: pool[0].tipoPension,
  };
}

/**
 * Elimina comentarios HTML y bloques <script>/<style> con regex no codiciosas
 * antes de cargar en Cheerio para reducir trabajo síncrono de DOM/CPU.
 */
function stripHeavyHtmlNoise(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

export function parseDatosAfiliado(input: string | Buffer): ParsedDatosAfiliado {
  const html = stripHeavyHtmlNoise(decodeLatin1OrUtf8(input));
  const $ = cheerio.load(html);

  const result: ParsedDatosAfiliado = {
    nss: null,
    apellidoPaterno: null,
    apellidoMaterno: null,
    nombre: null,
    sexo: null,
    curp: null,
    delegacion: null,
    subdelegacion: null,
    solicitudCount: 0,
    firstIdSolicitud: null,
    tipoPension: null,
    latestIdPago: null,
    latestIdPeriodo: null,
    latestIdGrupoFamiliar: null,
    solicitanteStatus: null,
    conceptoStatus: null,
    phoneStatus: null,
    telefono: null,
    loans: [],
  };

  let visibleNss: string | null = null;
  let nominaNss: string | null = null;

  // Fuentes confiables para NSS completo de 11 dígitos: inputs ocultos del formulario
  const hiddenNssRaw = $('input[name="nss"]').first().attr('value')?.trim() ?? '';
  const hiddenVerifRaw =
    $('input[name="verificador"]').first().attr('value')?.trim() ?? '';
  if (/^\d{1,10}$/.test(hiddenNssRaw) && /^\d$/.test(hiddenVerifRaw)) {
    result.nss = `${hiddenNssRaw.padStart(10, '0')}${hiddenVerifRaw}`;
  }

  // 1) y 4) Una sola pasada sobre tablas internas para DATOS AFILIADO y PRÉSTAMOS
  $('table').each((_, tbl) => {
    const $tbl = $(tbl);
    if ($tbl.find('table').length > 0) {
      return;
    }

    const tableText = normalizeText($tbl.text());
    const rows = $tbl.find('tr').toArray();

    // Sección DATOS AFILIADO
    if (tableText.includes('DATOS AFILIADO')) {
      for (const tr of rows) {
        const cells = $(tr).children('td, th').toArray();
        for (let i = 0; i < cells.length - 1; i++) {
          const label = normalizeText($(cells[i]).text()).replace(/:$/, '').trim();
          const value = cleanCellText($(cells[i + 1]).text());
          if (!label || !value) {
            continue;
          }

          if (label === 'NSS' && !visibleNss) {
            visibleNss = normalizeVisibleNss(value);
          } else if (label === 'APELLIDO PATERNO' && !result.apellidoPaterno) {
            result.apellidoPaterno = value;
          } else if (label === 'APELLIDO MATERNO' && !result.apellidoMaterno) {
            result.apellidoMaterno = value;
          } else if ((label === 'NOMBRE(S)' || label === 'NOMBRE') && !result.nombre) {
            result.nombre = value;
          } else if (label === 'SEXO' && !result.sexo) {
            result.sexo = value;
          } else if (label === 'CURP' && !result.curp) {
            result.curp = value.toUpperCase();
          } else if (label === 'DELEGACION' && !result.delegacion) {
            result.delegacion = value;
          } else if (label === 'SUBDELEGACION' && !result.subdelegacion) {
            result.subdelegacion = value;
          }
        }
      }
      return;
    }

    // Sección PRÉSTAMOS OTORGADOS POR LAS INSTITUCIONES FINANCIERAS
    if (
      rows.length < 2 ||
      !tableText.includes('ENTIDAD FINANCIERA') ||
      !tableText.includes('SALDO PENDIENTE')
    ) {
      return;
    }

    const headerIndexMap: Record<string, number> = {};
    let headerRowIndex = -1;

    for (let r = 0; r < Math.min(rows.length, 3); r++) {
      const cells = $(rows[r]).children('th, td').toArray();
      const candidate: Record<string, number> = {};

      cells.forEach((cell, idx) => {
        const text = normalizeText($(cell).text());
        if (text.includes('ENTIDAD FINANCIERA')) {
          candidate.financiera = idx;
        } else if (text.includes('NUMERO DE CONTRATO')) {
          candidate.contrato = idx;
        } else if (text.includes('ESTADO DEL PRESTAMO')) {
          candidate.estado = idx;
        } else if (text.includes('FECHA ALTA')) {
          candidate.fechaAlta = idx;
        } else if (text.includes('IMPORTE PRESTAMO')) {
          candidate.importePrestamo = idx;
        } else if (text.includes('DESCUENTO MENSUAL')) {
          candidate.descuentoMensual = idx;
        } else if (text.includes('SALDO PENDIENTE')) {
          candidate.saldoPendiente = idx;
        }
      });

      if (
        candidate.financiera !== undefined &&
        candidate.contrato !== undefined &&
        candidate.estado !== undefined &&
        candidate.saldoPendiente !== undefined
      ) {
        Object.assign(headerIndexMap, candidate);
        headerRowIndex = r;
        break;
      }
    }

    if (headerRowIndex === -1) {
      return;
    }

    for (let r = headerRowIndex + 1; r < rows.length; r++) {
      const cells = $(rows[r]).children('td, th').toArray();
      if (cells.length === 0) {
        continue;
      }

      const getCell = (key: string): string => {
        const idx = headerIndexMap[key];
        if (idx === undefined || idx >= cells.length) {
          return '';
        }
        return cleanCellText($(cells[idx]).text());
      };

      const rawEstado = getCell('estado');
      const normalizedEstado = normalizeText(rawEstado);

      if (!VALID_LOAN_STATES.has(normalizedEstado)) {
        continue;
      }

      const financiera = getCell('financiera');
      const contrato = getCell('contrato');
      const fechaAlta =
        parseDdMmYyyy(getCell('fechaAlta')) ?? new Date(Date.UTC(1970, 0, 1));
      // No copiar "Importe Préstamo" desde SISTRAP: siempre iniciar en null para captura manual
      const importePrestamo: number | null = null;
      const descuentoMensual = parseAmount(getCell('descuentoMensual'));
      const saldoPendiente = parseAmount(getCell('saldoPendiente'));

      if (!financiera && !contrato) {
        continue;
      }

      result.loans.push({
        financiera,
        contrato,
        estado: rawEstado,
        fechaAlta,
        importePrestamo,
        descuentoMensual,
        saldoPendiente,
      });
    }
  });

  // 2) Sección SOLICITUDES ASOCIADAS AL AFILIADO (div#solsPensionLabel)
  const solicitudSelection = selectMostRecentSolicitud($);
  result.solicitudCount = solicitudSelection.solicitudCount;
  result.firstIdSolicitud = solicitudSelection.selectedIdSolicitud;
  result.tipoPension = solicitudSelection.selectedTipoPension;

  if (result.solicitudCount === 0) {
    result.solicitanteStatus = RECORD_STATUS.SIN_DATOS;
    result.phoneStatus = PHONE_STATUS.SIN_TELEFONO_NI_URL;
    result.telefono = 'S/D';
  }

  // 3) Sección RESULTADOS DE NÓMINA (solo parámetros de Detalle Concepto; no sobrescribe tipoPension)
  const nominaElements = $('[onclick*="detallePagoNomina"]');
  if (nominaElements.length > 0) {
    const firstEl = $(nominaElements[0]);
    const onclickAttr = firstEl.attr('onclick') ?? '';
    const match = onclickAttr.match(
      /detallePagoNomina\s*\(\s*['"]([^'"]*)['"]\s*,\s*['"]([^'"]*)['"]\s*,\s*['"]([^'"]*)['"]\s*,\s*['"]([^'"]*)['"]\s*\)/i
    );

    if (match) {
      result.latestIdPago = match[1].trim() || null;
      nominaNss = normalizeNss(match[2].trim());
      result.latestIdPeriodo = match[3].trim() || null;
      result.latestIdGrupoFamiliar = match[4].trim() || null;
    }
  } else {
    result.conceptoStatus = RECORD_STATUS.SIN_DATOS;
  }

  if (!result.nss) {
    result.nss = nominaNss ?? visibleNss;
  }

  return result;
}
