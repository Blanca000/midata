import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import {
  AppConfig,
  getActiveDbPath,
  normalizePathForCompare,
  resolveBackupSettings,
  updateConfig,
} from '../../config/config-store';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { HttpError } from '../../middlewares/error.middleware';
import {
  AutoBackupResult,
  BackupFileInfo,
  BackupSettingsResponse,
  BackupValidationResult,
  CreateBackupResult,
  ListBackupsResult,
  UpdateBackupSettingsInput,
  updateBackupSettingsSchema,
} from './backups.schema';

const SQLITE_MAGIC_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
const REQUIRED_TABLES = ['User', 'DatabaseBatch', 'Affiliate', 'Loan'] as const;
const AUTO_BACKUP_FILE_RE = /^auto-(\d{4}-\d{2}-\d{2})\.db$/i;
const ALLOWED_BACKUP_EXTENSIONS = new Set(['.db', '.midata']);

function escapeSqliteString(value: string): string {
  return value.replace(/'/g, "''");
}

function toSqliteUrl(filePath: string): string {
  return `file:${path.resolve(filePath).replace(/\\/g, '/')}`;
}

export function formatLocalDate(date: Date = new Date()): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getActiveDatabasePaths(): string[] {
  const paths = new Set<string>([normalizePathForCompare(getActiveDbPath())]);

  const url = env.DATABASE_URL || process.env.DATABASE_URL;
  if (url && url.startsWith('file:')) {
    const rawPath = url.slice('file:'.length).split('?')[0];
    if (rawPath) {
      paths.add(normalizePathForCompare(rawPath));
    }
  }

  return Array.from(paths);
}

export async function createBackup(targetPath: string): Promise<CreateBackupResult> {
  const resolvedTarget = path.resolve(targetPath);
  const normalizedTarget = normalizePathForCompare(resolvedTarget);

  if (getActiveDatabasePaths().includes(normalizedTarget)) {
    throw new HttpError(
      400,
      'La ruta de respaldo no puede coincidir con la base de datos activa (midata.db).'
    );
  }

  const parentDir = path.dirname(resolvedTarget);
  fs.mkdirSync(parentDir, { recursive: true });

  if (fs.existsSync(resolvedTarget)) {
    fs.unlinkSync(resolvedTarget);
  }

  const sqliteTarget = escapeSqliteString(resolvedTarget.replace(/\\/g, '/'));
  await prisma.$executeRawUnsafe(`VACUUM INTO '${sqliteTarget}'`);

  const stats = fs.statSync(resolvedTarget);
  return {
    filePath: resolvedTarget,
    fileName: path.basename(resolvedTarget),
    sizeBytes: stats.size,
    createdAt: stats.mtime.toISOString(),
  };
}

export async function runAutoBackup(): Promise<AutoBackupResult> {
  const deletedFiles: string[] = [];

  try {
    const { backupDir, retentionDays } = resolveBackupSettings();
    fs.mkdirSync(backupDir, { recursive: true });

    const today = formatLocalDate(new Date());
    const fileName = `auto-${today}.db`;
    const targetPath = path.join(backupDir, fileName);

    let created = false;
    if (!fs.existsSync(targetPath)) {
      await createBackup(targetPath);
      created = true;
    }

    // Rotación: ordenar auto-YYYY-MM-DD.db por fecha descendente y conservar los últimos retentionDays
    const entries = fs.readdirSync(backupDir, { withFileTypes: true });
    const autoFiles: Array<{ name: string; date: string; fullPath: string }> = [];

    for (const entry of entries) {
      if (!entry.isFile()) {
        continue;
      }
      const match = AUTO_BACKUP_FILE_RE.exec(entry.name);
      if (!match) {
        continue;
      }
      autoFiles.push({
        name: entry.name,
        date: match[1],
        fullPath: path.join(backupDir, entry.name),
      });
    }

    autoFiles.sort(
      (a, b) => b.date.localeCompare(a.date) || b.name.localeCompare(a.name)
    );

    const toDelete = autoFiles.slice(retentionDays);
    for (const item of toDelete) {
      try {
        fs.unlinkSync(item.fullPath);
        deletedFiles.push(item.name);
      } catch (err) {
        console.error(`No se pudo eliminar respaldo antiguo "${item.name}":`, err);
      }
    }

    return {
      created,
      filePath: targetPath,
      fileName,
      deletedFiles,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Error desconocido al ejecutar respaldo automático.';
    console.error('Error en respaldo automático:', message);
    return {
      created: false,
      filePath: null,
      fileName: null,
      deletedFiles,
      error: message,
    };
  }
}

export async function validateSqliteBackup(
  filePath: string
): Promise<BackupValidationResult> {
  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    return { valid: false, reason: 'El archivo de respaldo no existe.' };
  }

  let stats: fs.Stats;
  try {
    stats = fs.statSync(resolved);
  } catch {
    return { valid: false, reason: 'No se pudo leer la información del archivo.' };
  }

  if (!stats.isFile() || stats.size < SQLITE_MAGIC_HEADER.length) {
    return {
      valid: false,
      reason: 'El archivo está vacío o no es un archivo SQLite válido.',
    };
  }

  // Verificar cabecera mágica de 16 bytes "SQLite format 3\0"
  let fd: number | null = null;
  try {
    fd = fs.openSync(resolved, 'r');
    const header = Buffer.alloc(SQLITE_MAGIC_HEADER.length);
    const bytesRead = fs.readSync(fd, header, 0, SQLITE_MAGIC_HEADER.length, 0);
    if (bytesRead < SQLITE_MAGIC_HEADER.length || !header.equals(SQLITE_MAGIC_HEADER)) {
      return {
        valid: false,
        reason: 'El archivo no corresponde a una base de datos SQLite válida (cabecera inválida).',
      };
    }
  } catch {
    return { valid: false, reason: 'No se pudo leer el encabezado del archivo.' };
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignorar
      }
    }
  }

  const tempClient = new PrismaClient({
    datasources: { db: { url: toSqliteUrl(resolved) } },
    log: ['error'],
  });

  try {
    const integrityRows = await tempClient.$queryRawUnsafe<
      Array<Record<string, unknown>>
    >('PRAGMA integrity_check;');

    const firstValue =
      integrityRows.length === 1
        ? String(
            integrityRows[0].integrity_check ??
              Object.values(integrityRows[0])[0] ??
              ''
          )
            .trim()
            .toLowerCase()
        : '';

    if (firstValue !== 'ok') {
      return {
        valid: false,
        reason: 'La comprobación de integridad de SQLite falló (archivo corrupto).',
      };
    }

    const tableRows = await tempClient.$queryRawUnsafe<Array<{ name: string }>>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('User', 'DatabaseBatch', 'Affiliate', 'Loan');`
    );
    const presentTables = new Set(tableRows.map((row) => row.name));
    const missingTables = REQUIRED_TABLES.filter((table) => !presentTables.has(table));

    if (missingTables.length > 0) {
      return {
        valid: false,
        reason: `El archivo SQLite no contiene las tablas requeridas de midata: ${missingTables.join(', ')}.`,
        missingTables,
      };
    }

    const [batchesCount, affiliatesCount, loansCount, usersCount] =
      await Promise.all([
        tempClient.databaseBatch.count(),
        tempClient.affiliate.count(),
        tempClient.loan.count(),
        tempClient.user.count(),
      ]);

    return {
      valid: true,
      fileName: path.basename(resolved),
      sizeBytes: stats.size,
      integrityCheck: 'ok',
      batchesCount,
      affiliatesCount,
      loansCount,
      usersCount,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    const isCorrupt =
      /corrupt|malformed|not a database|file is encrypted/i.test(detail);
    return {
      valid: false,
      reason: isCorrupt
        ? 'El archivo SQLite está corrupto o no se puede leer.'
        : 'No se pudo validar el archivo de respaldo SQLite.',
    };
  } finally {
    await tempClient.$disconnect().catch(() => undefined);
  }
}

export function listBackups(): ListBackupsResult {
  const settings = resolveBackupSettings();

  if (!fs.existsSync(settings.backupDir)) {
    return {
      ...settings,
      dirAccessible: false,
      files: [],
    };
  }

  try {
    const entries = fs.readdirSync(settings.backupDir, { withFileTypes: true });
    const files: BackupFileInfo[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) {
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_BACKUP_EXTENSIONS.has(ext)) {
        continue;
      }

      const fullPath = path.join(settings.backupDir, entry.name);
      try {
        const stats = fs.statSync(fullPath);
        files.push({
          name: entry.name,
          path: fullPath,
          sizeBytes: stats.size,
          modifiedAt: stats.mtime.toISOString(),
        });
      } catch {
        // omitir archivo inaccesible individualmente
      }
    }

    files.sort((a, b) => {
      const diff = Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
      return diff !== 0 ? diff : b.name.localeCompare(a.name);
    });

    return {
      ...settings,
      dirAccessible: true,
      files,
    };
  } catch {
    return {
      ...settings,
      dirAccessible: false,
      files: [],
    };
  }
}

export function updateBackupSettings(
  input: UpdateBackupSettingsInput
): BackupSettingsResponse {
  const parsed = updateBackupSettingsSchema.parse(input);
  const patch: Partial<AppConfig> = {};

  if (parsed.backupDir === null) {
    patch.backupDir = undefined;
  } else if (parsed.backupDir !== undefined) {
    const resolvedDir = path.resolve(parsed.backupDir);

    if (fs.existsSync(resolvedDir)) {
      let stats: fs.Stats;
      try {
        stats = fs.statSync(resolvedDir);
      } catch {
        throw new HttpError(
          400,
          'No se pudo acceder a la carpeta de respaldos seleccionada.'
        );
      }
      if (!stats.isDirectory()) {
        throw new HttpError(
          400,
          'La ruta de respaldos debe corresponder a una carpeta, no a un archivo.'
        );
      }
    }

    const probePath = path.join(
      resolvedDir,
      `.midata-write-test-${crypto.randomUUID()}.tmp`
    );

    try {
      fs.mkdirSync(resolvedDir, { recursive: true });
      fs.writeFileSync(probePath, 'ok', 'utf8');
      fs.unlinkSync(probePath);
    } catch {
      try {
        if (fs.existsSync(probePath)) {
          fs.unlinkSync(probePath);
        }
      } catch {
        // ignorar
      }
      throw new HttpError(
        400,
        'La carpeta de respaldos no se pudo crear o no tiene permisos de escritura.'
      );
    }

    patch.backupDir = resolvedDir;
  }

  if (parsed.retentionDays !== undefined) {
    patch.retentionDays = parsed.retentionDays;
  }

  updateConfig(patch);
  return resolveBackupSettings();
}
