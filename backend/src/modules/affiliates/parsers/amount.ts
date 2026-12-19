/**
 * Round a floating-point number to 2 decimal places avoiding -0.
 */
export function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Normalize text for header/label comparisons:
 * strip accents (NFD), uppercase/lowercase, trim and collapse whitespace.
 */
export function normalizeText(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse currency / decimal strings in both supported formats:
 * - Nómina/concepto: "$ 7,722.33", "-$ 536.68", "$ -536.68" -> 7722.33, -536.68
 * - Préstamos HTML (ES format): "$175.267,20" -> 175267.20
 */
export function parseAmount(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) {
    return 0;
  }

  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? round2(raw) : 0;
  }

  const cleanedInput = raw.replace(/\u00a0/g, ' ').trim();
  if (!cleanedInput) {
    return 0;
  }

  const isNegative = /-/.test(cleanedInput);
  // Keep only digits, dots and commas
  const numeric = cleanedInput.replace(/[^0-9.,]/g, '');
  if (!numeric) {
    return 0;
  }

  const lastDot = numeric.lastIndexOf('.');
  const lastComma = numeric.lastIndexOf(',');
  let normalized: string;

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      // ES format: 175.267,20 -> remove dots, comma becomes dot
      normalized = numeric.replace(/\./g, '').replace(',', '.');
    } else {
      // US/MX format: 7,722.33 -> remove commas
      normalized = numeric.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const commaCount = (numeric.match(/,/g) ?? []).length;
    const digitsAfter = numeric.length - lastComma - 1;
    if (commaCount === 1 && digitsAfter <= 2) {
      normalized = numeric.replace(',', '.');
    } else {
      normalized = numeric.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const dotCount = (numeric.match(/\./g) ?? []).length;
    const digitsAfter = numeric.length - lastDot - 1;
    if (dotCount === 1 && digitsAfter <= 2) {
      normalized = numeric;
    } else if (dotCount > 1) {
      normalized = numeric.replace(/\./g, '');
    } else {
      // Single dot with 3+ trailing digits -> thousands separator (e.g. 1.234)
      normalized = digitsAfter === 3 ? numeric.replace(/\./g, '') : numeric;
    }
  } else {
    normalized = numeric;
  }

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) {
    return 0;
  }

  const signed = isNegative ? -Math.abs(parsed) : parsed;
  return round2(signed);
}
