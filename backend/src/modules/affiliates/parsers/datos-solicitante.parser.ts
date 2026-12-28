import { PHONE_STATUS, PhoneStatus } from '../status.constants';
import { normalizeText } from './amount';

export interface ParsedDatosSolicitante {
  apellidoPaterno: string | null;
  apellidoMaterno: string | null;
  nombre: string | null;
  sexo: string | null;
  umfControl: string | null;
  direccion: string | null;
  colonia: string | null;
  cp: string | null;
  municipio: string | null;
  entidad: string | null;
  telefono: string | null;
  correo: string | null;
}

interface LabelDef {
  field: keyof ParsedDatosSolicitante;
  pattern: RegExp;
}

// Etiquetas ordenadas de más específica a menos específica.
// Se soportan variaciones con/sin acentos y espacios opcionales alrededor de paréntesis.
const LABELS: LabelDef[] = [
  {
    field: 'direccion',
    pattern:
      /Direcci[oó]n\s*\(\s*Calle\s*-\s*N[uú]mero\s*Exterior\s*-\s*N[uú]mero\s*Interior\s*\)\s*:/gi,
  },
  {
    field: 'municipio',
    pattern: /Delegaci[oó]n\s+o\s+Municipio\s*:/gi,
  },
  {
    field: 'cp',
    pattern: /C[oó]digo\s+Postal\s*:/gi,
  },
  {
    field: 'correo',
    pattern: /Correo\s+electr[oó]nico\s*:/gi,
  },
  {
    field: 'umfControl',
    pattern: /UMF(?:\s+de)?\s+Control\s*:/gi,
  },
  {
    field: 'colonia',
    pattern: /Colonia\s*:/gi,
  },
  {
    field: 'entidad',
    pattern: /Entidad\s*:/gi,
  },
  {
    field: 'telefono',
    pattern: /Tel[eé]fono\s*:/gi,
  },
  {
    field: 'apellidoPaterno',
    pattern: /Apellido\s+Paterno\s*:/gi,
  },
  {
    field: 'apellidoMaterno',
    pattern: /Apellido\s+Materno\s*:/gi,
  },
  {
    field: 'nombre',
    pattern: /Nombre(?:\(s\))?\s*:/gi,
  },
  {
    field: 'sexo',
    pattern: /Sexo\s*:/gi,
  },
];

// Otras etiquetas frecuentes del bloque que delimitan el final del valor anterior
const BOUNDARY_PATTERNS: RegExp[] = [
  /Fecha\s+de\s+Nacimiento\s*:/gi,
  /Estado\s+Civil\s*:/gi,
  /CURP\s*:/gi,
  /RFC\s*:/gi,
  /NSS\s*:/gi,
  /Delegaci[oó]n\s*:/gi,
  /Subdelegaci[oó]n\s*:/gi,
  /Datos\s+del\s+Solicitante/gi,
];

function cleanValue(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }
  const cleaned = raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || /^[-–—]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function matchHeaderLabel(rawCell: string): keyof ParsedDatosSolicitante | null {
  const normalized = normalizeText(rawCell).replace(/:$/, '').trim();
  if (!normalized) {
    return null;
  }
  if (normalized.startsWith('DIRECCION') && normalized.includes('CALLE')) {
    return 'direccion';
  }
  if (normalized === 'DELEGACION O MUNICIPIO') {
    return 'municipio';
  }
  if (normalized === 'CODIGO POSTAL') {
    return 'cp';
  }
  if (normalized === 'CORREO ELECTRONICO') {
    return 'correo';
  }
  if (normalized === 'UMF CONTROL' || normalized === 'UMF DE CONTROL') {
    return 'umfControl';
  }
  if (normalized === 'COLONIA') {
    return 'colonia';
  }
  if (normalized === 'ENTIDAD') {
    return 'entidad';
  }
  if (normalized === 'TELEFONO') {
    return 'telefono';
  }
  if (normalized === 'APELLIDO PATERNO') {
    return 'apellidoPaterno';
  }
  if (normalized === 'APELLIDO MATERNO') {
    return 'apellidoMaterno';
  }
  if (normalized === 'NOMBRE(S)' || normalized === 'NOMBRE') {
    return 'nombre';
  }
  if (normalized === 'SEXO') {
    return 'sexo';
  }
  return null;
}

function isKnownLabelLine(line: string): boolean {
  const cells = line.split('\t').map((cell) => cell.trim()).filter(Boolean);
  if (cells.length === 0) {
    return false;
  }
  return cells.every((cell) => {
    const trimmed = cell.trim();
    if (!trimmed.endsWith(':')) {
      return false;
    }
    if (matchHeaderLabel(trimmed) !== null) {
      return true;
    }
    return BOUNDARY_PATTERNS.some((pattern) => {
      const rx = new RegExp(pattern.source, pattern.flags);
      return rx.test(trimmed);
    });
  });
}

function assignField(
  result: ParsedDatosSolicitante,
  field: keyof ParsedDatosSolicitante | null,
  raw: string | undefined
): void {
  if (!field || result[field] !== null) {
    return;
  }
  const value = cleanValue(raw);
  if (!value) {
    return;
  }
  if (field === 'telefono' && value.toUpperCase() === 'N/A') {
    return;
  }
  if (field === 'umfControl' && value.toUpperCase() === 'N/A') {
    return;
  }
  result[field] = value;
}

function parseTabularFormat(
  lines: string[],
  result: ParsedDatosSolicitante
): boolean {
  let matchedAnyTabularRow = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!isKnownLabelLine(line)) {
      continue;
    }

    const rawHeaders = line.split('\t');
    const nonEmptyHeaders = rawHeaders.map((h) => h.trim()).filter(Boolean);
    const hasMultipleLabels = nonEmptyHeaders.length >= 2;
    const isSingleLabelWithNextLineValue =
      nonEmptyHeaders.length === 1 && matchHeaderLabel(nonEmptyHeaders[0]) !== null;

    if (!hasMultipleLabels && !isSingleLabelWithNextLineValue) {
      continue;
    }

    const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
    if (!nextLine || isKnownLabelLine(nextLine)) {
      continue;
    }

    if (hasMultipleLabels) {
      matchedAnyTabularRow = true;
      const rawValues = nextLine.split('\t');

      if (rawValues.length === rawHeaders.length) {
        // Alineación exacta por índice de columna (respeta celdas vacías intermedias)
        for (let col = 0; col < rawHeaders.length; col++) {
          const field = matchHeaderLabel(rawHeaders[col]);
          assignField(result, field, rawValues[col]);
        }
      } else {
        // Respaldo: filtrar celdas vacías espaciadoras y emparejar en orden
        const nonEmptyValues = rawValues.map((v) => v.trim()).filter(Boolean);
        for (let idx = 0; idx < nonEmptyHeaders.length; idx++) {
          const field = matchHeaderLabel(nonEmptyHeaders[idx]);
          assignField(result, field, nonEmptyValues[idx]);
        }
      }

      i++; // Saltar la línea de valores ya consumida
    } else if (isSingleLabelWithNextLineValue && !nextLine.includes('\t')) {
      const field = matchHeaderLabel(nonEmptyHeaders[0]);
      assignField(result, field, nextLine);
      i++;
    }
  }

  return matchedAnyTabularRow;
}

export function isValidPhone(telefono: string | null): boolean {
  if (!telefono) {
    return false;
  }
  const normalized = telefono.trim().toUpperCase();
  if (
    !normalized ||
    normalized === 'S/D' ||
    normalized === 'N/A' ||
    normalized === 'SIN TELEFONO' ||
    normalized === 'SIN TELÉFONO'
  ) {
    return false;
  }
  const digits = normalized.replace(/\D/g, '');
  return digits.length >= 7;
}

export function resolvePhoneOutcome(
  rawPhone: string | null,
  solicitudCount: number
): { telefono: string | null; phoneStatus: PhoneStatus } {
  if (isValidPhone(rawPhone)) {
    return {
      telefono: rawPhone!.trim(),
      phoneStatus: PHONE_STATUS.CON_TELEFONO,
    };
  }

  if (solicitudCount <= 1) {
    return {
      telefono: 'S/D',
      phoneStatus: PHONE_STATUS.SIN_TELEFONO_NI_URL,
    };
  }

  return {
    telefono: null,
    phoneStatus: PHONE_STATUS.PENDIENTE_CON_URL,
  };
}

export function parseDatosSolicitante(text: string): ParsedDatosSolicitante {
  const result: ParsedDatosSolicitante = {
    apellidoPaterno: null,
    apellidoMaterno: null,
    nombre: null,
    sexo: null,
    umfControl: null,
    direccion: null,
    colonia: null,
    cp: null,
    municipio: null,
    entidad: null,
    telefono: null,
    correo: null,
  };

  const normalized = text.replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');
  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/[ \f\v]+$/g, ''))
    .filter((line) => line.trim().length > 0);

  // 1) Formato tabular real de SISTRAP (etiquetas en una fila con \t, valores en la siguiente)
  const parsedTabular = parseTabularFormat(lines, result);
  if (parsedTabular) {
    return result;
  }

  // 2) Respaldo: formato lineal ("Etiqueta: valor")
  interface MatchEntry {
    field: keyof ParsedDatosSolicitante | null;
    start: number;
    end: number;
  }

  const matches: MatchEntry[] = [];

  for (const def of LABELS) {
    const regex = new RegExp(def.pattern.source, def.pattern.flags);
    let m: RegExpExecArray | null;
    while ((m = regex.exec(normalized)) !== null) {
      matches.push({
        field: def.field,
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }

  for (const boundary of BOUNDARY_PATTERNS) {
    const regex = new RegExp(boundary.source, boundary.flags);
    let m: RegExpExecArray | null;
    while ((m = regex.exec(normalized)) !== null) {
      const overlaps = matches.some(
        (existing) => m!.index >= existing.start && m!.index < existing.end
      );
      if (!overlaps) {
        matches.push({
          field: null,
          start: m.index,
          end: m.index + m[0].length,
        });
      }
    }
  }

  matches.sort((a, b) => a.start - b.start);

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    if (!current.field) {
      continue;
    }

    const nextStart =
      i + 1 < matches.length ? matches[i + 1].start : normalized.length;
    const rawSegment = normalized.slice(current.end, nextStart);
    const segLines = rawSegment
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    assignField(result, current.field, segLines[0]);
  }

  return result;
}
