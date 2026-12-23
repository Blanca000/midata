import { normalizeText, parseAmount, round2 } from './amount';

export interface ParsedDetalleConcepto {
  liquidezEfectiva: number;
  percepcionesActuales: number;
  capacidadActualPct: number;
}

// Extrae las columnas Porcentaje e Importe ubicadas inmediatamente después de las dos fechas:
// Fecha Inicial (DD/MM/YYYY)  Fecha Final (DD/MM/YYYY)  Porcentaje  Días  Importe
const CONCEPT_ROW_PATTERN =
  /\d{2}\/\d{2}\/\d{4}\s+\d{2}\/\d{2}\/\d{4}\s+(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?\s+(-?\s*\$\s*-?[\d.,]+)/;

export function parseDetalleConcepto(text: string): ParsedDetalleConcepto {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  let liquidezEfectiva = 0;
  let totalNegativos = 0;

  for (const line of lines) {
    const normalized = normalizeText(line);

    if (normalized.includes('TOTAL CONCEPTO GLOBAL')) {
      continue;
    }

    if (
      normalized.startsWith('GRUPO FAMILIAR') ||
      (normalized.startsWith('CONCEPTO') &&
        (normalized.includes('IMPORTE') || normalized.includes('MONTO')))
    ) {
      continue;
    }

    const match = line.match(CONCEPT_ROW_PATTERN);
    if (!match) {
      continue;
    }

    const porcentaje = Number(match[1]);
    const importe = parseAmount(match[2]);

    if (importe > 0) {
      // Solo sumar importes positivos con Porcentaje exacto 100 o 15 (incluye 002 - AGUINALDO)
      if (porcentaje === 100 || porcentaje === 15) {
        liquidezEfectiva += importe;
      }
    } else if (importe < 0) {
      // Sumar el valor absoluto de TODOS los importes negativos sin importar concepto ni porcentaje
      totalNegativos += Math.abs(importe);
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
  };
}
