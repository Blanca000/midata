import { z } from 'zod';

export const PHONE_STATUS = {
  CON_TELEFONO: 'CON_TELEFONO',
  PENDIENTE_CON_URL: 'PENDIENTE_CON_URL',
  SIN_TELEFONO_NI_URL: 'SIN_TELEFONO_NI_URL',
} as const;

export const phoneStatusSchema = z.enum([
  PHONE_STATUS.CON_TELEFONO,
  PHONE_STATUS.PENDIENTE_CON_URL,
  PHONE_STATUS.SIN_TELEFONO_NI_URL,
]);

export type PhoneStatus = z.infer<typeof phoneStatusSchema>;

export const RECORD_STATUS = {
  PENDIENTE: 'PENDIENTE',
  PROCESADO: 'PROCESADO',
  SIN_DATOS: 'SIN_DATOS',
} as const;

export const recordStatusSchema = z.enum([
  RECORD_STATUS.PENDIENTE,
  RECORD_STATUS.PROCESADO,
  RECORD_STATUS.SIN_DATOS,
]);

export type RecordStatus = z.infer<typeof recordStatusSchema>;
