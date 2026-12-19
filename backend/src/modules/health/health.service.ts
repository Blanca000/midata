import { prisma } from '../../config/prisma';

export async function checkHealth() {
  await prisma.$queryRaw`SELECT 1`;
  return {
    status: 'ok',
    database: 'connected',
    timestamp: new Date().toISOString(),
  };
}
