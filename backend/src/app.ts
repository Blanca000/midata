import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { healthRoutes } from './modules/health/health.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { batchesRoutes } from './modules/batches/batches.routes';
import { affiliatesRoutes } from './modules/affiliates/affiliates.routes';
import { errorMiddleware } from './middlewares/error.middleware';

export function createApp() {
  const app = express();

  const allowedOrigins = env.CORS_ORIGIN.split(',').map((origin) => origin.trim());

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
      exposedHeaders: ['Content-Disposition'],
    })
  );
  app.use(express.json({ limit: '25mb' }));

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/batches', batchesRoutes);
  app.use('/api/affiliates', affiliatesRoutes);

  app.use((_req, res) => {
    res.status(404).json({ message: 'Ruta no encontrada.' });
  });

  app.use(errorMiddleware);

  return app;
}
