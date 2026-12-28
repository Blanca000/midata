/**
 * Formatea una fecha UTC como AAMMDD (YYMMDD), ej. 2024-12-20 -> "241220".
 */
export function formatDateYYMMDD(date: Date): string {
  const yy = String(date.getUTCFullYear()).slice(-2);
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

/**
 * Formatea una fecha UTC como DD/MM/YYYY, ej. 2024-12-20 -> "20/12/2024".
 */
export function formatDateDDMMYYYY(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Convierte un importe a código numérico sin punto decimal ni ceros decimales innecesarios,
 * rellenando con ceros a la izquierda únicamente si tiene menos de 6 dígitos.
 */
export function buildCrmAmountCode(amount: number): string {
  const digits = Number(amount).toString().replace('.', '');
  return digits.length < 6 ? digits.padStart(6, '0') : digits;
}

/**
 * Construye el ID único de préstamo para CRM:
 * - Si existe amount: "{nss}-{AAMMDD}-{amountCode}"
 * - Si amount es null: "{nss}-{AAMMDD}" (sin guion final)
 */
export function buildCrmLoanId(
  nss: string,
  fechaAlta: Date,
  amount: number | null
): string {
  const cleanNss = nss.trim().padStart(11, '0');
  const datePart = formatDateYYMMDD(fechaAlta);
  if (amount === null || amount === undefined) {
    return `${cleanNss}-${datePart}`;
  }
  const amountCode = buildCrmAmountCode(amount);
  return `${cleanNss}-${datePart}-${amountCode}`;
}

/**
 * Precalcula las mensualidades con la misma fórmula de Excel:
 * - Si amount es null: devuelve null
 * - deduote > 0 ? Math.round((amount * 1.8) / deduote) : 0
 */
export function calculateCrmInstallments(
  amount: number | null,
  deduote: number
): number | null {
  if (amount === null || amount === undefined) {
    return null;
  }
  if (deduote <= 0) {
    return 0;
  }
  return Math.round((amount * 1.8) / deduote);
}
