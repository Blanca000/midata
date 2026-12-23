import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { healthRoutes } from './modules/health/health.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { batchesRoutes } from './modules/batches/batches.routes';
import { affiliatesRoutes } from './modules/affiliates/affiliates.routes';
import { backupsRoutes } from './modules/backups/backups.routes';
import { errorMiddleware } from './middlewares/error.middleware';

export interface CreateAppOptions {
  staticDir?: string;
}

export function createApp(options: CreateAppOptions = {}) {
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
  app.use('/api/backups', backupsRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'Ruta no encontrada.' });
  });

  if (options.staticDir) {
    const resolvedStaticDir = path.resolve(options.staticDir);
    const indexHtmlPath = path.join(resolvedStaticDir, 'index.html');

    if (fs.existsSync(resolvedStaticDir)) {
      app.use(express.static(resolvedStaticDir));

      if (fs.existsSync(indexHtmlPath)) {
        app.use((req, res, next) => {
          if (req.method === 'GET' && !req.path.startsWith('/api')) {
            res.sendFile(indexHtmlPath);
            return;
          }
          next();
        });
      }
    }
  }

  app.use((_req, res) => {
    res.status(404).json({ message: 'Ruta no encontrada.' });
  });

  app.use(errorMiddleware);

  return app;
}
