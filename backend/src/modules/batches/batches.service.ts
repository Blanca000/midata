import path from 'path';
import { prisma } from '../../config/prisma';
import { HttpError } from '../../middlewares/error.middleware';
import {
  buildAffiliateLinks,
  CaptureStep,
} from '../affiliates/url-builder';
import { parseAffiliatesFromExcel } from './excel.parser';

export async function listBatches() {
  const batches = await prisma.databaseBatch.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      fileName: true,
      totalRecords: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: {
          affiliates: {
            where: {
              phoneStatus: {
                not: 'CON_TELEFONO',
              },
            },
          },
        },
      },
    },
  });

  return batches.map((batch) => ({
    id: batch.id,
    name: batch.name,
    fileName: batch.fileName,
    totalRecords: batch.totalRecords,
    pendingPhones: batch._count.affiliates,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
  }));
}

export async function getBatchById(id: number) {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      fileName: true,
      totalRecords: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  return batch;
}

interface UploadBatchParams {
  fileBuffer: Buffer;
  originalName: string;
  customName?: string;
  createdById: number;
}

export async function createBatchFromExcel(params: UploadBatchParams) {
  const parsedRows = await parseAffiliatesFromExcel(params.fileBuffer);

  const defaultName = path
    .basename(params.originalName, path.extname(params.originalName))
    .trim();
  const batchName = params.customName?.trim() || defaultName || 'Base de datos';

  const batch = await prisma.$transaction(async (tx) => {
    const createdBatch = await tx.databaseBatch.create({
      data: {
        name: batchName,
        fileName: params.originalName,
        totalRecords: parsedRows.length,
        createdById: params.createdById,
      },
      select: {
        id: true,
        name: true,
        fileName: true,
        totalRecords: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.affiliate.createMany({
      data: parsedRows.map((row, index) => ({
        batchId: createdBatch.id,
        rowNumber: index + 1,
        nss: row.nss,
        curp: row.curp,
        apellidoPaterno: row.apellidoPaterno,
        apellidoMaterno: row.apellidoMaterno,
        nombre: row.nombre,
      })),
    });

    return createdBatch;
  });

  return batch;
}

export async function listBatchAffiliates(
  batchId: number,
  page: number,
  limit: number,
  step: CaptureStep = 'afiliado'
) {
  const batch = await prisma.databaseBatch.findUnique({
    where: { id: batchId },
    select: { id: true },
  });

  if (!batch) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  const skip = (page - 1) * limit;

  const [rows, totalItems] = await Promise.all([
    prisma.affiliate.findMany({
      where: { batchId },
      orderBy: { rowNumber: 'asc' },
      skip,
      take: limit,
      select: {
        id: true,
        batchId: true,
        rowNumber: true,
        nss: true,
        curp: true,
        apellidoPaterno: true,
        apellidoMaterno: true,
        nombre: true,
        solicitudCount: true,
        firstIdSolicitud: true,
        latestIdPago: true,
        latestIdPeriodo: true,
        latestIdGrupoFamiliar: true,
        rawDatosAfiliadoHash: true,
        rawDatosSolicitanteHash: true,
        rawDetalleConceptoHash: true,
        phoneStatus: true,
        afiliadoStatus: true,
        solicitanteStatus: true,
        conceptoStatus: true,
        createdAt: true,
      },
    }),
    prisma.affiliate.count({ where: { batchId } }),
  ]);

  const items = rows.map((row) => {
    const links = buildAffiliateLinks(row, step);
    const hasRawData =
      step === 'afiliado'
        ? Boolean(row.rawDatosAfiliadoHash)
        : step === 'solicitante'
          ? Boolean(row.rawDatosSolicitanteHash)
          : Boolean(row.rawDetalleConceptoHash);

    return {
      id: row.id,
      batchId: row.batchId,
      rowNumber: row.rowNumber,
      nss: row.nss,
      curp: row.curp,
      apellidoPaterno: row.apellidoPaterno,
      apellidoMaterno: row.apellidoMaterno,
      nombre: row.nombre,
      phoneStatus: row.phoneStatus,
      afiliadoStatus: row.afiliadoStatus,
      solicitanteStatus: row.solicitanteStatus,
      conceptoStatus: row.conceptoStatus,
      hasRawData,
      linkNss: links.linkNss,
      linkCurp: links.linkCurp,
      createdAt: row.createdAt,
    };
  });

  const totalPages = Math.max(1, Math.ceil(totalItems / limit));

  return {
    items,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
}

export async function deleteBatch(id: number) {
  const existing = await prisma.databaseBatch.findUnique({
    where: { id },
    select: { id: true, name: true, totalRecords: true },
  });

  if (!existing) {
    throw new HttpError(404, 'Base de datos no encontrada.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.loan.deleteMany({
      where: { affiliate: { batchId: id } },
    });
    await tx.affiliate.deleteMany({
      where: { batchId: id },
    });
    await tx.databaseBatch.delete({
      where: { id },
    });
  });

  return existing;
}
