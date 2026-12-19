import { normalizeText, parseAmount, round2 } from './amount';

export interface ParsedDetalleConcepto {
  liquidezEfectiva: number;
  percepcionesActuales: number;
  capacidadActualPct: number;
}

// Coincide importes monetarios con signo opcional antes o después de "$":
// Ej.: "$ 7,722.33", "-$ 536.68", "$ -536.68", "$175.267,20", "$ 1234.56", "-536.68"
const AMOUNT_PATTERN =
  /[-+]?\s*\$\s*[-+]?\s*(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)|[-+]?(?:\d{1,3}(?:[.,]\d{3})+[.,]\d{1,2}|\d+[.,]\d{2})/g;

function extractLastAmount(line: string): number | null {
  const regex = new RegExp(AMOUNT_PATTERN.source, AMOUNT_PATTERN.flags);
  const matches = line.match(regex);
  if (!matches || matches.length === 0) {
    return null;
  }
  return parseAmount(matches[matches.length - 1]);
}

export function parseDetalleConcepto(text: string): ParsedDetalleConcepto {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  let liquidezEfectiva = 0;
  let percepcionesActuales = 0;
  let waitingForGlobalTotalAmount = false;

  for (const line of lines) {
    const normalized = normalizeText(line);

    if (waitingForGlobalTotalAmount) {
      const amount = extractLastAmount(line);
      if (amount !== null) {
        percepcionesActuales = amount;
        waitingForGlobalTotalAmount = false;
        continue;
      }
    }

    if (normalized.includes('TOTAL CONCEPTO GLOBAL')) {
      const amount = extractLastAmount(line);
      if (amount !== null) {
        percepcionesActuales = amount;
      } else {
        waitingForGlobalTotalAmount = true;
      }
      continue;
    }

    // Ignorar encabezados sin importe
    const amount = extractLastAmount(line);
    if (amount === null) {
      continue;
    }

    // Ignorar otras líneas de encabezado/resumen con palabras de total
    if (
      normalized.startsWith('CONCEPTO') &&
      (normalized.includes('IMPORTE') || normalized.includes('MONTO'))
    ) {
      continue;
    }

    // Sumar todos los importes ESTRICTAMENTE POSITIVOS (incluye 002 - AGUINALDO)
    if (amount > 0) {
      liquidezEfectiva += amount;
    }
  }

  liquidezEfectiva = round2(liquidezEfectiva);
  percepcionesActuales = round2(percepcionesActuales);

  const capacidadActualPct =
    percepcionesActuales > 0
      ? round2(((liquidezEfectiva * 0.3) * 100) / percepcionesActuales)
      : 0;

  return {
    liquidezEfectiva,
    percepcionesActuales,
    capacidadActualPct,
  };
}
