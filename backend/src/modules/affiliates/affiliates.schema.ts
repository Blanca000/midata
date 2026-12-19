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
