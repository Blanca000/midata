import { z } from 'zod';

export const recordsFilterSchema = z.enum([
  'todos',
  'sin_telefono_todos',
  'pendientes_url',
  'sin_telefono_url',
  'con_telefono',
]);

export type RecordsFilter = z.infer<typeof recordsFilterSchema>;

export const updatePhoneSchema = z.object({
  telefono: z
    .string()
    .trim()
    .min(1, 'Ingresa un teléfono válido o escribe "S/D".')
    .max(50, 'El teléfono no puede exceder 50 caracteres.'),
});

export type UpdatePhoneInput = z.infer<typeof updatePhoneSchema>;

export const updateLoanAmountSchema = z.object({
  importePrestamo: z.preprocess(
    (val) => {
      if (val === null) {
        return null;
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === '') {
          return null;
        }
        const parsed = Number(trimmed);
        return Number.isNaN(parsed) ? val : parsed;
      }
      return val;
    },
    z
      .number({ invalid_type_error: 'Ingresa un importe numérico válido.' })
      .finite('El importe debe ser un número válido.')
      .min(0, 'El importe préstamo no puede ser negativo.')
      .nullable()
  ),
});

export type UpdateLoanAmountInput = z.infer<typeof updateLoanAmountSchema>;

export const exportTypeSchema = z.enum(['full', 'contacts', 'crm']);
export type ExportType = z.infer<typeof exportTypeSchema>;
