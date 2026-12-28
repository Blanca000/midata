import http from 'http';
import { AddressInfo } from 'net';
import { createApp } from './app';
import { bootstrap } from './config/bootstrap';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { runAutoBackup } from './modules/backups/backups.service';

export interface StartServerOptions {
  port?: number;
  dataDir?: string;
  staticDir?: string;
  migrationsDir?: string;
  autoBackup?: boolean;
}

export interface StartedServer {
  server: http.Server;
  port: number;
  shutdown: () => Promise<void>;
}

export async function startServer(
  options: StartServerOptions = {}
): Promise<StartedServer> {
  await bootstrap({
    dataDir: options.dataDir,
    migrationsDir: options.migrationsDir,
  });

  const app = createApp({ staticDir: options.staticDir });
  const targetPort = options.port ?? env.PORT;

  const server = await new Promise<http.Server>((resolve, reject) => {
    const instance = app.listen(targetPort, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });

  const address = server.address() as AddressInfo | null;
  const resolvedPort = address?.port ?? targetPort;
  let closed = false;

  const shutdown = async (): Promise<void> => {
    if (closed) {
      return;
    }
    closed = true;

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeAllConnections?.();
    });
    await prisma.$disconnect();
  };

  console.log(`Servidor backend escuchando en http://127.0.0.1:${resolvedPort}`);

  if (options.autoBackup !== false) {
    void runAutoBackup().catch((error) => {
      console.error('Error inesperado al iniciar respaldo automático:', error);
    });
  }

  return { server, port: resolvedPort, shutdown };
}

if (require.main === module) {
  let activeShutdown: (() => Promise<void>) | null = null;

  startServer({
    port: env.PORT,
    dataDir: process.env.DATA_DIR,
    staticDir: process.env.STATIC_DIR,
    migrationsDir: process.env.MIGRATIONS_DIR,
  })
    .then(({ shutdown }) => {
      activeShutdown = shutdown;
    })
    .catch((error) => {
      console.error('Error al iniciar el servidor backend:', error);
      process.exit(1);
    });

  const handleSignal = (signal: string) => {
    console.log(`Recibida señal ${signal}, cerrando servidor...`);
    if (activeShutdown) {
      void activeShutdown().finally(() => process.exit(0));
    } else {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
}
