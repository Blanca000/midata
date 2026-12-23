import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const limitLabel = req.originalUrl.startsWith('/api/backups')
        ? '200 MB'
        : '10 MB';
      res.status(400).json({
        message: `El archivo excede el tamaño máximo permitido (${limitLabel}).`,
      });
      return;
    }
    res.status(400).json({ message: `Error al subir el archivo: ${err.message}` });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      message: 'Datos de entrada inválidos.',
      errors: err.flatten().fieldErrors,
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }

  console.error('Error no controlado:', err);
  res.status(500).json({ message: 'Error interno del servidor.' });
}
