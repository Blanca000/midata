import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { HttpError } from '../../middlewares/error.middleware';
import {
  PHONE_STATUS,
  RECORD_STATUS,
} from '../affiliates/status.constants';
import { CaptureStep } from '../affiliates/url-builder';
import {
  parseDatosAfiliado,
  ParsedDatosAfiliado,
} from '../affiliates/parsers/datos-afiliado.parser';
import {
  parseDatosSolicitante,
  ParsedDatosSolicitante,
  resolvePhoneOutcome,
} from '../affiliates/parsers/datos-solicitante.parser';
import {
  parseDetalleConcepto,
  ParsedDetalleConcepto,
} from '../affiliates/parsers/detalle-concepto.parser';
import { CaptureEntryInput } from './capture.schema';

export interface CaptureConflict {
  affiliateId: number;
  reason: string;
}

export function normalizeRawText(rawText: string): string {
  return rawText.trim().replace(/\s+/g, ' ');
}

export function hashNormalizedText(normalized: string): string {
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

const STEP_FIELDS: Record<
  CaptureStep,
  {
    rawField: 'rawDatosAfiliado' | 'rawDatosSolicitante' | 'rawDetalleConcepto';
    hashField:
      | 'rawDatosAfiliadoHash'
      | 'rawDatosSolicitanteHash'
      | 'rawDetalleConceptoHash';
  }
> = {
  afiliado: {
    rawField: 'rawDatosAfiliado',
    hashField: 'rawDatosAfiliadoHash',
  },
  solicitante: {
    rawField: 'rawDatosSolicitante',
    hashField: 'rawDatosSolicitanteHash',
  },
  concepto: {
    rawField: 'rawDetalleConcepto',
    hashField: 'rawDetalleConceptoHash',
  },
};

function toDecimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

type PreparsedCapture =
  | { step: 'afiliado'; parsed: ParsedDatosAfiliado }
  | { step: 'solicitante'; parsed: ParsedDatosSolicitante }
  | { step: 'concepto'; parsed: ParsedDetalleConcepto };

/**
 * Persiste los datos ya parseados fuera de la transacción para mantener mínimo
 * el tiempo de bloqueo exclusivo de escritura en SQLite.
 */
async function persistParsedCapture(
  tx: Prisma.TransactionClient,
  affiliateId: number,
  preparsed: PreparsedCapture
): Promise<void> {
  if (preparsed.step === 'afiliado') {
    const parsed = preparsed.parsed;
    const existing = await tx.affiliate.findUnique({
      where: { id: affiliateId },
      select: {
        nss: true,
        solicitanteStatus: true,
        conceptoStatus: true,
        phoneStatus: true,
        telefono: true,
      },
    });

    const updateData: Prisma.AffiliateUpdateInput = {
      solicitudCount: parsed.solicitudCount,
      firstIdSolicitud: parsed.firstIdSolicitud,
      tipoPension: parsed.tipoPension,
      latestIdPago: parsed.latestIdPago,
      latestIdPeriodo: parsed.latestIdPeriodo,
      latestIdGrupoFamiliar: parsed.latestIdGrupoFamiliar,
      afiliadoStatus: RECORD_STATUS.PROCESADO,
    };

    // Preservar siempre el NSS válido de 11 dígitos ya cargado desde el Excel.
    const existingNss = existing?.nss?.trim() ?? '';
    if (!/^\d{11}$/.test(existingNss) && parsed.nss) {
      updateData.nss = parsed.nss;
    }
    if (parsed.apellidoPaterno) {
      updateData.apellidoPaterno = parsed.apellidoPaterno;
    }
    if (parsed.apellidoMaterno) {
      updateData.apellidoMaterno = parsed.apellidoMaterno;
    }
    if (parsed.nombre) {
      updateData.nombre = parsed.nombre;
    }
    if (parsed.sexo) {
      updateData.sexo = parsed.sexo;
    }
    if (parsed.curp) {
      updateData.curp = parsed.curp;
    }
    if (parsed.delegacion) {
      updateData.delegacion = parsed.delegacion;
    }
    if (parsed.subdelegacion) {
      updateData.subdelegacion = parsed.subdelegacion;
    }
    if (parsed.solicitudCount === 0) {
      updateData.solicitanteStatus = RECORD_STATUS.SIN_DATOS;
      updateData.phoneStatus = PHONE_STATUS.SIN_TELEFONO_NI_URL;
      updateData.telefono = 'S/D';
    } else if (existing?.solicitanteStatus === RECORD_STATUS.SIN_DATOS) {
      // Al volver a pegar un HTML que ahora sí tiene solicitudes, reabrir el estado
      updateData.solicitanteStatus = RECORD_STATUS.PENDIENTE;
      if (
        existing.phoneStatus === PHONE_STATUS.SIN_TELEFONO_NI_URL &&
        existing.telefono === 'S/D'
      ) {
        updateData.telefono = null;
      }
    }
    if (parsed.conceptoStatus === RECORD_STATUS.SIN_DATOS) {
      updateData.conceptoStatus = RECORD_STATUS.SIN_DATOS;
    } else if (existing?.conceptoStatus === RECORD_STATUS.SIN_DATOS) {
      // Al volver a pegar un HTML que ahora sí tiene nómina, reabrir el estado
      updateData.conceptoStatus = RECORD_STATUS.PENDIENTE;
    }

    await tx.affiliate.update({
      where: { id: affiliateId },
      data: updateData,
    });

    // Conservar importes editados manualmente al re-capturar (emparejando por contrato o financiera|fechaAlta)
    const previousLoans = await tx.loan.findMany({
      where: { affiliateId },
      select: {
        contrato: true,
        financiera: true,
        fechaAlta: true,
        importePrestamo: true,
      },
    });

    const editedByContract = new Map<string, Prisma.Decimal>();
    const editedByFallback = new Map<string, Prisma.Decimal>();
    for (const prev of previousLoans) {
      if (prev.importePrestamo === null) {
        continue;
      }
      const contractKey = prev.contrato.trim().toUpperCase();
      if (contractKey) {
        editedByContract.set(contractKey, prev.importePrestamo);
      }
      const fallbackKey = `${prev.financiera.trim().toUpperCase()}|${prev.fechaAlta.toISOString().slice(0, 10)}`;
      editedByFallback.set(fallbackKey, prev.importePrestamo);
    }

    // Reemplazar préstamos previos del afiliado al re-procesar
    await tx.loan.deleteMany({ where: { affiliateId } });
    if (parsed.loans.length > 0) {
      await tx.loan.createMany({
        data: parsed.loans.map((loan) => {
          const contractKey = loan.contrato.trim().toUpperCase();
          const fallbackKey = `${loan.financiera.trim().toUpperCase()}|${loan.fechaAlta.toISOString().slice(0, 10)}`;
          const preservedImporte =
            (contractKey ? editedByContract.get(contractKey) : undefined) ??
            editedByFallback.get(fallbackKey) ??
            null;

          return {
            affiliateId,
            financiera: loan.financiera,
            contrato: loan.contrato,
            estado: loan.estado,
            fechaAlta: loan.fechaAlta,
            importePrestamo:
              loan.importePrestamo !== null
                ? toDecimal(loan.importePrestamo)
                : preservedImporte,
            descuentoMensual: toDecimal(loan.descuentoMensual),
            saldoPendiente: toDecimal(loan.saldoPendiente),
          };
        }),
      });
    }
    return;
  }

  if (preparsed.step === 'solicitante') {
    const parsed = preparsed.parsed;
    const current = await tx.affiliate.findUnique({
      where: { id: affiliateId },
      select: { sexo: true, solicitudCount: true },
    });

    const phoneOutcome = resolvePhoneOutcome(
      parsed.telefono,
      current?.solicitudCount ?? 0
    );

    const updateData: Prisma.AffiliateUpdateInput = {
      solicitanteApellidoPaterno: parsed.apellidoPaterno,
      solicitanteApellidoMaterno: parsed.apellidoMaterno,
      solicitanteNombre: parsed.nombre,
      solicitanteSexo: parsed.sexo,
      umfControl: parsed.umfControl,
      direccion: parsed.direccion,
      colonia: parsed.colonia,
      cp: parsed.cp,
      municipio: parsed.municipio,
      entidad: parsed.entidad,
      correo: parsed.correo,
      telefono: phoneOutcome.telefono,
      phoneStatus: phoneOutcome.phoneStatus,
      solicitanteStatus: RECORD_STATUS.PROCESADO,
    };

    if (!current?.sexo && parsed.sexo) {
      updateData.sexo = parsed.sexo;
    }

    await tx.affiliate.update({
      where: { id: affiliateId },
      data: updateData,
    });
    return;
  }

  // preparsed.step === 'concepto'
  const parsed = preparsed.parsed;
  await tx.affiliate.update({
    where: { id: affiliateId },
    data: {
      liquidezEfectiva: toDecimal(parsed.liquidezEfectiva),
      percepcionesActuales: toDecimal(parsed.percepcionesActuales),
      capacidadActualPct: toDecimal(parsed.capacidadActualPct),
      totalConceptoGlobal:
        parsed.totalConceptoGlobal !== null
          ? toDecimal(parsed.totalConceptoGlobal)
          : null,
      conceptoStatus: RECORD_STATUS.PROCESADO,
    },
  });

  // Reemplazar filas estructuradas previas de conceptos al re-procesar
  await tx.conceptDetail.deleteMany({ where: { affiliateId } });
  if (parsed.concepts.length > 0) {
    await tx.conceptDetail.createMany({
      data: parsed.concepts.map((item, index) => ({
        affiliateId,
        sortOrder: index,
        grupoFamiliar: item.grupoFamiliar,
        concepto: item.concepto,
        componente: item.componente,
        fechaInicial: item.fechaInicial,
        fechaFinal: item.fechaFinal,
        porcentaje: new Prisma.Decimal(item.porcentaje.toString()),
        dias: new Prisma.Decimal(item.dias.toString()),
        importe: toDecimal(item.importe),
      })),
    });
  }
}

export async function saveBatchCapturePage(
  batchId: number,
  step: CaptureStep,
  entries: CaptureEntryInput[]
) {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id: batchId },
    select: { id: true },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  // Filtrar solo filas con texto no vacío (permitir filas vacías).
  const nonEmptyEntries = entries
    .map((entry) => {
      const normalized = normalizeRawText(entry.rawText);
      return {
        affiliateId: entry.affiliateId,
        rawText: entry.rawText.trim(),
        normalized,
        hash: normalized ? hashNormalizedText(normalized) : '',
      };
    })
    .filter((entry) => entry.normalized.length > 0);

  const ignoredEmptyCount = entries.length - nonEmptyEntries.length;

  if (nonEmptyEntries.length === 0) {
    return {
      hasConflicts: false as const,
      savedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      ignoredEmptyCount,
      savedIds: [] as number[],
    };
  }

  // Validar que no se repita affiliateId en el mismo payload
  const seenAffiliateIds = new Set<number>();
  for (const entry of nonEmptyEntries) {
    if (seenAffiliateIds.has(entry.affiliateId)) {
      throw new HttpError(
        400,
        `El affiliateId ${entry.affiliateId} aparece repetido en la solicitud.`
      );
    }
    seenAffiliateIds.add(entry.affiliateId);
  }

  const { rawField, hashField } = STEP_FIELDS[step];

  // Verificar que todos los affiliateId pertenezcan a este lote y saber cuáles ya tenían datos
  const targetAffiliates = await prisma.affiliate.findMany({
    where: {
      batchId,
      id: { in: Array.from(seenAffiliateIds) },
    },
    select: {
      id: true,
      [hashField]: true,
    } as Prisma.AffiliateSelect,
  });

  if (targetAffiliates.length !== seenAffiliateIds.size) {
    throw new HttpError(
      400,
      'Uno o más registros no pertenecen a la base de datos indicada.'
    );
  }

  let updatedCount = 0;
  for (const target of targetAffiliates) {
    const previousHash = (target as Record<string, unknown>)[hashField];
    if (typeof previousHash === 'string' && previousHash.length > 0) {
      updatedCount++;
    }
  }
  const createdCount = nonEmptyEntries.length - updatedCount;

  const conflictMap = new Map<number, string>();

  // 1) Detectar duplicados dentro de la misma página
  const hashToAffiliateIds = new Map<string, number[]>();
  for (const entry of nonEmptyEntries) {
    const group = hashToAffiliateIds.get(entry.hash) ?? [];
    group.push(entry.affiliateId);
    hashToAffiliateIds.set(entry.hash, group);
  }

  for (const group of hashToAffiliateIds.values()) {
    if (group.length > 1) {
      for (const affiliateId of group) {
        const others = group.filter((id) => id !== affiliateId).join(', ');
        conflictMap.set(
          affiliateId,
          `Texto duplicado en la misma página (coincide con ID ${others}).`
        );
      }
    }
  }

  // 2) Detectar duplicados contra otros registros del mismo batchId en PostgreSQL
  const hashes = Array.from(hashToAffiliateIds.keys());
  const existingMatches = await prisma.affiliate.findMany({
    where: {
      batchId,
      [hashField]: { in: hashes },
    } as Prisma.AffiliateWhereInput,
    select: {
      id: true,
      [hashField]: true,
    } as Prisma.AffiliateSelect,
  });

  for (const match of existingMatches) {
    const existingId = Number(match.id);
    const existingHash = (match as Record<string, unknown>)[hashField];
    if (typeof existingHash !== 'string') {
      continue;
    }

    const submittingIds = hashToAffiliateIds.get(existingHash) ?? [];
    for (const affiliateId of submittingIds) {
      if (existingId !== affiliateId && !conflictMap.has(affiliateId)) {
        conflictMap.set(
          affiliateId,
          `Texto ya guardado en otro registro del mismo lote (ID ${existingId}).`
        );
      }
    }
  }

  if (conflictMap.size > 0) {
    const conflicts: CaptureConflict[] = Array.from(conflictMap.entries()).map(
      ([affiliateId, reason]) => ({ affiliateId, reason })
    );
    return {
      hasConflicts: true as const,
      conflicts,
    };
  }

  // 3) Parsear fuera de la transacción SQLite (cediendo el event loop entre filas en Electron)
  const preparedEntries: Array<{
    affiliateId: number;
    rawText: string;
    hash: string;
    preparsed: PreparsedCapture;
  }> = [];

  for (let i = 0; i < nonEmptyEntries.length; i++) {
    if (i > 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    const entry = nonEmptyEntries[i];
    const preparsed: PreparsedCapture =
      step === 'afiliado'
        ? { step: 'afiliado', parsed: parseDatosAfiliado(entry.rawText) }
        : step === 'solicitante'
          ? { step: 'solicitante', parsed: parseDatosSolicitante(entry.rawText) }
          : { step: 'concepto', parsed: parseDetalleConcepto(entry.rawText) };

    preparedEntries.push({
      affiliateId: entry.affiliateId,
      rawText: entry.rawText,
      hash: entry.hash,
      preparsed,
    });
  }

  // 4) Guardar atómicamente texto crudo, hash SHA-256 y campos ya parseados
  await prisma.$transaction(async (tx) => {
    for (const entry of preparedEntries) {
      await tx.affiliate.update({
        where: { id: entry.affiliateId },
        data: {
          [rawField]: entry.rawText,
          [hashField]: entry.hash,
        } as Prisma.AffiliateUpdateInput,
      });

      await persistParsedCapture(tx, entry.affiliateId, entry.preparsed);
    }
  });

  return {
    hasConflicts: false as const,
    savedCount: nonEmptyEntries.length,
    createdCount,
    updatedCount,
    ignoredEmptyCount,
    savedIds: nonEmptyEntries.map((entry) => entry.affiliateId),
  };
}
