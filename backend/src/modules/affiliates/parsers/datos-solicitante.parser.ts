import { PhoneStatus } from '@prisma/client';

export interface ParsedDatosSolicitante {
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
    field: 'sexo',
    pattern: /Sexo\s*:/gi,
  },
];

// Otras etiquetas frecuentes del bloque que delimitan el final del valor anterior
const BOUNDARY_PATTERNS: RegExp[] = [
  /Apellido\s+Paterno\s*:/gi,
  /Apellido\s+Materno\s*:/gi,
  /Nombre(?:\(s\))?\s*:/gi,
  /Fecha\s+de\s+Nacimiento\s*:/gi,
  /Estado\s+Civil\s*:/gi,
  /CURP\s*:/gi,
  /RFC\s*:/gi,
  /NSS\s*:/gi,
  /Delegaci[oó]n\s*:/gi,
  /Subdelegaci[oó]n\s*:/gi,
  /Datos\s+del\s+Solicitante/gi,
];

function cleanValue(raw: string): string | null {
  const cleaned = raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || /^[-–—]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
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
      phoneStatus: PhoneStatus.CON_TELEFONO,
    };
  }

  if (solicitudCount <= 1) {
    return {
      telefono: 'S/D',
      phoneStatus: PhoneStatus.SIN_TELEFONO_NI_URL,
    };
  }

  return {
    telefono: null,
    phoneStatus: PhoneStatus.PENDIENTE_CON_URL,
  };
}

export function parseDatosSolicitante(text: string): ParsedDatosSolicitante {
  const result: ParsedDatosSolicitante = {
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
      // Evitar colisionar con "Delegación o Municipio:"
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

    const nextStart = i + 1 < matches.length ? matches[i + 1].start : normalized.length;
    const rawSegment = normalized.slice(current.end, nextStart);
    // Tomar el texto hasta el primer salto de línea con contenido (o todo si está en una línea)
    const lines = rawSegment.split('\n').map((line) => line.trim()).filter(Boolean);
    const value = lines.length > 0 ? cleanValue(lines[0]) : null;

    if (value && result[current.field] === null) {
      result[current.field] = value;
    }
  }

  return result;
}
