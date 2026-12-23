import { PrismaClient } from '@prisma/client';
import { env } from './env';

let activeClient: PrismaClient | null = null;
let activeDatabaseUrl: string | null = null;

function createClient(databaseUrl?: string): PrismaClient {
  const url = databaseUrl ?? (env.DATABASE_URL || process.env.DATABASE_URL);
  return new PrismaClient({
    ...(url ? { datasources: { db: { url } } } : {}),
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export async function initPrisma(databaseUrl: string): Promise<PrismaClient> {
  if (activeClient && activeDatabaseUrl === databaseUrl) {
    return activeClient;
  }

  if (activeClient) {
    await activeClient.$disconnect().catch(() => undefined);
  }

  activeClient = createClient(databaseUrl);
  activeDatabaseUrl = databaseUrl;
  return activeClient;
}

export function getPrisma(): PrismaClient {
  if (!activeClient) {
    activeClient = createClient();
    activeDatabaseUrl = env.DATABASE_URL || process.env.DATABASE_URL || null;
  }
  return activeClient;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getPrisma();
    const value = Reflect.get(client as object, prop, receiver);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
