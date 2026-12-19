import { Request, Response, NextFunction } from 'express';
import { checkHealth } from './health.service';

export async function getHealth(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await checkHealth();
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
