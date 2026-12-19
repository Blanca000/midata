import { Request, Response, NextFunction } from 'express';
import { login } from './auth.service';
import { LoginInput } from './auth.schema';

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await login(req.body as LoginInput);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
