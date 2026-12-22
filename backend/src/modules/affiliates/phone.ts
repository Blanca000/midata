/**
 * Normaliza un número telefónico mexicano a 12 dígitos ("52" + 10 dígitos).
 * Reglas:
 * 1. Si es nulo, vacío o "S/D", devuelve null.
 * 2. Elimina todo carácter no numérico (\D).
 * 3. Mientras tenga > 10 dígitos y empiece con "52", quita "52" del inicio.
 * 4. Si el resultado tiene exactamente 10 dígitos, antepone "52". Si no, devuelve null.
 */
export function normalizeMexicanPhone(rawPhone: string | null | undefined): string | null {
  if (rawPhone === null || rawPhone === undefined) {
    return null;
  }

  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed.toUpperCase() === 'S/D') {
    return null;
  }

  let digits = trimmed.replace(/\D/g, '');
  while (digits.length > 10 && digits.startsWith('52')) {
    digits = digits.slice(2);
  }

  if (digits.length !== 10) {
    return null;
  }

  return `52${digits}`;
}
