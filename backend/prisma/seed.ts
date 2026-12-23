import path from 'path';
import dotenv from 'dotenv';
import { bootstrap } from '../src/config/bootstrap';
import { prisma } from '../src/config/prisma';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function main() {
  await bootstrap();
  console.log('Seed idempotente completado.');
}

main()
  .catch((error) => {
    console.error('Error al ejecutar seed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
