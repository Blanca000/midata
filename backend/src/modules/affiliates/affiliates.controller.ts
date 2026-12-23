import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { HttpError } from '../../middlewares/error.middleware';
import {
  exportTypeSchema,
  recordsFilterSchema,
  updateLoanAmountSchema,
  updatePhoneSchema,
} from './affiliates.schema';
import {
  exportBatchContactsToExcel,
  exportBatchCrmToExcel,
  exportBatchToExcel,
  getAffiliateDetailById,
  listBatchRecords,
  updateAffiliatePhone,
  updateLoanImporte,
} from './affiliates.service';

export async function listBatchRecordsController(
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

    const rawFilter = req.query.filter ?? 'todos';
    const parsedFilter = recordsFilterSchema.safeParse(rawFilter);
    if (!parsedFilter.success) {
      throw new HttpError(
        400,
        'Filtro inválido. Valores permitidos: todos, sin_telefono_todos, pendientes_url, sin_telefono_url, con_telefono.'
      );
    }

    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const result = await listBatchRecords({
      batchId,
      search,
      filter: parsedFilter.data,
      page: rawPage,
      limit: rawLimit,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getAffiliateDetailController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const affiliateId = Number(req.params.id);
    if (!Number.isInteger(affiliateId) || affiliateId <= 0) {
      throw new HttpError(400, 'ID de afiliado inválido.');
    }

    const affiliate = await getAffiliateDetailById(affiliateId);
    res.status(200).json(affiliate);
  } catch (error) {
    next(error);
  }
}

export async function updateAffiliatePhoneController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const affiliateId = Number(req.params.id);
    if (!Number.isInteger(affiliateId) || affiliateId <= 0) {
      throw new HttpError(400, 'ID de afiliado inválido.');
    }

    const parsed = updatePhoneSchema.safeParse(req.body);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const result = await updateAffiliatePhone(affiliateId, parsed.data.telefono);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function exportBatchController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const batchId = Number(req.params.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new HttpError(400, 'ID de lote inválido.');
    }

    const rawType = req.query.type ?? 'full';
    const parsedType = exportTypeSchema.safeParse(rawType);
    if (!parsedType.success) {
      throw new HttpError(
        400,
        'Tipo de exportación inválido. Valores permitidos: full, contacts, crm.'
      );
    }

    const { buffer, fileName } =
      parsedType.data === 'contacts'
        ? await exportBatchContactsToExcel(batchId)
        : parsedType.data === 'crm'
          ? await exportBatchCrmToExcel(batchId)
          : await exportBatchToExcel(batchId);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.status(200).send(buffer);
  } catch (error) {
    next(error);
  }
}

export async function updateLoanImporteController(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const loanId = Number(req.params.loanId);
    if (!Number.isInteger(loanId) || loanId <= 0) {
      throw new HttpError(400, 'ID de préstamo inválido.');
    }

    const parsed = updateLoanAmountSchema.safeParse(req.body);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const loan = await updateLoanImporte(loanId, parsed.data.importePrestamo);
    res.status(200).json(loan);
  } catch (error) {
    next(error);
  }
}
