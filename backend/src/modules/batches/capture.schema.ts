import { z } from 'zod';

export const captureStepSchema = z.enum(['afiliado', 'solicitante', 'concepto']);

export const captureEntrySchema = z.object({
  affiliateId: z.coerce.number().int().positive('affiliateId debe ser un entero positivo.'),
  rawText: z.string().default(''),
});

export const capturePayloadSchema = z
  .array(captureEntrySchema)
  .max(20, 'Solo se permiten hasta 20 registros por página.');

export type CaptureEntryInput = z.infer<typeof captureEntrySchema>;
