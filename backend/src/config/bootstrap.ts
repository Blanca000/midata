import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { configureEnv } from './env';
import { getDataDir, readConfig, updateConfig } from './config-store';
import { initPrisma } from './prisma';

export interface BootstrapOptions {
  dataDir?: string;
  migrationsDir?: string;
}

export interface BootstrapResult {
  dataDir: string;
  backupsDir: string;
  dbPath: string;
  databaseUrl: string;
  migrationsDir: string;
  migrationsApplied: string[];
  seededAdmin: boolean;
}

/**
 * Divide un script SQLite en sentencias individuales respetando comentarios `--`
 * y cadenas delimitadas por comillas simples `'...'` o dobles `"..."`.
 */
function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
    }

    if (ch === "'" && !inDoubleQuote) {
      if (inSingleQuote && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      if (inDoubleQuote && next === '"') {
        current += '""';
        i++;
        continue;
      }
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }

    if (ch === ';' && !inSingleQuote && !inDoubleQuote) {
      const trimmed = current.trim();
      if (trimmed) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail) {
    statements.push(tail);
  }

  return statements;
}

function resolveJwtSecret(dataDir: string): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  const config = readConfig(dataDir);

  if (typeof config.jwtSecret === 'string' && config.jwtSecret.trim().length >= 16) {
    return config.jwtSecret.trim();
  }

  const generated = crypto.randomBytes(48).toString('hex');
  updateConfig({ jwtSecret: generated }, dataDir);
  return generated;
}

function resolveMigrationsDir(override?: string): string {
  if (override) {
    return path.resolve(override);
  }
  return path.resolve(__dirname, '../../prisma/migrations');
}

export async function bootstrap(
  options: BootstrapOptions = {}
): Promise<BootstrapResult> {
  // 1) Asegurar existencia de DATA_DIR y DATA_DIR/backups
  const dataDir = getDataDir(options.dataDir);
  const backupsDir = path.join(dataDir, 'backups');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  // 2) Resolver y persistir JWT_SECRET en DATA_DIR/config.json si no viene en process.env
  const jwtSecret = resolveJwtSecret(dataDir);
  process.env.JWT_SECRET = jwtSecret;
  process.env.DATA_DIR = dataDir;

  // 3) Configurar DATABASE_URL apuntando a DATA_DIR/midata.db
  const dbPath = path.join(dataDir, 'midata.db');
  const databaseUrl = `file:${dbPath.replace(/\\/g, '/')}`;
  process.env.DATABASE_URL = databaseUrl;

  configureEnv({
    DATA_DIR: dataDir,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
  });

  // 4) Inicializar PrismaClient y activar PRAGMAs de SQLite optimizados para WAL
  const client = await initPrisma(databaseUrl);
  await client.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await client.$executeRawUnsafe('PRAGMA synchronous = NORMAL;');
  await client.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await client.$queryRawUnsafe('PRAGMA wal_autocheckpoint = 2000;');
  await client.$executeRawUnsafe('PRAGMA foreign_keys = ON;');

  // 5) Aplicar migraciones SQLite de forma idempotente en _midata_migrations
  const migrationsDir = resolveMigrationsDir(options.migrationsDir);
  const migrationsApplied: string[] = [];

  await client.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "_midata_migrations" (
      "name" TEXT NOT NULL PRIMARY KEY,
      "appliedAt" TEXT NOT NULL
    );
  `);

  const appliedRows = await client.$queryRawUnsafe<Array<{ name: string }>>(
    'SELECT "name" FROM "_midata_migrations";'
  );
  const appliedSet = new Set(appliedRows.map((row) => row.name));

  if (fs.existsSync(migrationsDir)) {
    const entries = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    for (const migrationName of entries) {
      if (appliedSet.has(migrationName)) {
        continue;
      }

      const sqlPath = path.join(migrationsDir, migrationName, 'migration.sql');
      if (!fs.existsSync(sqlPath)) {
        continue;
      }

      const sql = fs.readFileSync(sqlPath, 'utf8');
      const allStatements = splitSqlStatements(sql);
      const foreignKeysToggleRe = /^PRAGMA\s+foreign_keys\s*=\s*(OFF|ON|0|1)\s*$/i;
      const needsForeignKeysOff = allStatements.some((stmt) =>
        /^PRAGMA\s+foreign_keys\s*=\s*(OFF|0)\s*$/i.test(stmt)
      );
      const txStatements = needsForeignKeysOff
        ? allStatements.filter((stmt) => !foreignKeysToggleRe.test(stmt))
        : allStatements;

      if (needsForeignKeysOff) {
        await client.$executeRawUnsafe('PRAGMA foreign_keys = OFF;');
      }

      try {
        await client.$transaction(async (tx) => {
          for (const stmt of txStatements) {
            await tx.$executeRawUnsafe(stmt);
          }
          await tx.$executeRawUnsafe(
            'INSERT INTO "_midata_migrations" ("name", "appliedAt") VALUES (?, ?);',
            migrationName,
            new Date().toISOString()
          );
        });
      } finally {
        if (needsForeignKeysOff) {
          await client.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
        }
      }

      migrationsApplied.push(migrationName);
    }
  }

  // 6) Seed idempotente del usuario admin sin sobrescribir contraseñas existentes
  let seededAdmin = false;
  const userCount = await client.user.count();
  const envUser = process.env.SEED_ADMIN_USER?.trim();
  const envPassword = process.env.SEED_ADMIN_PASSWORD;

  if (userCount === 0) {
    const username = envUser || 'admin';
    const password = envPassword || 'Admin1234!';
    const passwordHash = await bcrypt.hash(password, 12);

    await client.user.create({
      data: { username, passwordHash },
    });
    seededAdmin = true;
  } else if (envUser && envPassword) {
    const existing = await client.user.findUnique({
      where: { username: envUser },
      select: { id: true },
    });
    if (!existing) {
      const passwordHash = await bcrypt.hash(envPassword, 12);
      await client.user.create({
        data: { username: envUser, passwordHash },
      });
      seededAdmin = true;
    }
  }

  return {
    dataDir,
    backupsDir,
    dbPath,
    databaseUrl,
    migrationsDir,
    migrationsApplied,
    seededAdmin,
  };
}
