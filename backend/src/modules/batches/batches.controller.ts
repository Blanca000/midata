import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { HttpError } from '../../middlewares/error.middleware';
import {
  createBatchFromExcel,
  deleteBatch,
  getBatchById,
  listBatchAffiliates,
  listBatches,
} from './batches.service';
import {
  capturePayloadSchema,
  captureStepSchema,
} from './capture.schema';
import { saveBatchCapturePage } from './capture.service';

export async function listBatchesController(
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const batches = await listBatches();
    res.status(200).json(batches);
  } catch (error) {
    next(error);
  }
}

export async function getBatchByIdController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Number(req.params.batchId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 'ID de lote inválido.');
    }

    const batch = await getBatchById(id);
    res.status(200).json(batch);
  } catch (error) {
    next(error);
  }
}

export async function deleteBatchController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Number(req.params.batchId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 'ID de lote inválido.');
    }

    const deleted = await deleteBatch(id);
    res.status(200).json({
      message: `Base de datos "${deleted.name}" eliminada correctamente.`,
      deletedId: deleted.id,
    });
  } catch (error) {
    next(error);
  }
}

export async function uploadBatchController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'No autorizado.');
    }

    if (!req.file) {
      throw new HttpError(400, 'Debes adjuntar un archivo Excel (.xlsx).');
    }

    const customName =
      typeof req.body?.name === 'string' ? req.body.name : undefined;

    const batch = await createBatchFromExcel({
      fileBuffer: req.file.buffer,
      originalName: req.file.originalname,
      customName,
      createdById: req.user.sub,
    });

    res.status(201).json(batch);
  } catch (error) {
    next(error);
  }
}

export async function listBatchAffiliatesController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const batchId = Number(req.params.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new HttpError(400, 'ID de lote inválido.');
    }

    const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 20;

    if (!Number.isInteger(rawPage) || rawPage < 1) {
      throw new HttpError(400, 'El parámetro "page" debe ser un entero positivo.');
    }

    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
      throw new HttpError(400, 'El parámetro "limit" debe ser un entero entre 1 y 100.');
    }

    const rawStep = req.query.step ?? 'afiliado';
    const parsedStep = captureStepSchema.safeParse(rawStep);
    if (!parsedStep.success) {
      throw new HttpError(
        400,
        'El parámetro "step" debe ser afiliado, solicitante o concepto.'
      );
    }

    const result = await listBatchAffiliates(
      batchId,
      rawPage,
      rawLimit,
      parsedStep.data
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function saveBatchCaptureController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const batchId = Number(req.params.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new HttpError(400, 'ID de lote inválido.');
    }

    const parsedStep = captureStepSchema.safeParse(req.params.step);
    if (!parsedStep.success) {
      throw new HttpError(
        400,
        'La etapa debe ser afiliado, solicitante o concepto.'
      );
    }

    const parsedPayload = capturePayloadSchema.safeParse(req.body);
    if (!parsedPayload.success) {
      next(parsedPayload.error);
      return;
    }

    const result = await saveBatchCapturePage(
      batchId,
      parsedStep.data,
      parsedPayload.data
    );

    if ('hasConflicts' in result && result.hasConflicts) {
      res.status(409).json({
        message:
          'Se detectaron textos duplicados en las filas resaltadas. Sus campos fueron limpiados para que puedas volver a pegarlos.',
        conflicts: result.conflicts,
      });
      return;
    }

    let message = 'No se enviaron textos para guardar en esta página.';
    if (result.savedCount > 0) {
      if (result.updatedCount === result.savedCount) {
        message =
          result.updatedCount === 1
            ? 'Se actualizó 1 registro correctamente.'
            : `Se actualizaron ${result.updatedCount} registros correctamente.`;
      } else if (result.createdCount === result.savedCount) {
        message =
          result.createdCount === 1
            ? 'Se guardó 1 registro correctamente.'
            : `Se guardaron ${result.createdCount} registros correctamente.`;
      } else {
        message = `Se procesaron ${result.savedCount} registros (${result.createdCount} nuevos, ${result.updatedCount} actualizados).`;
      }
    }

    res.status(200).json({
      savedCount: result.savedCount,
      createdCount: result.createdCount,
      updatedCount: result.updatedCount,
      ignoredEmptyCount: result.ignoredEmptyCount,
      savedIds: result.savedIds,
      message,
    });
  } catch (error) {
    next(error);
  }
}
