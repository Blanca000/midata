import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from './env';

export const DEFAULT_RETENTION_DAYS = 14;
export const MIN_RETENTION_DAYS = 1;
export const MAX_RETENTION_DAYS = 90;

export interface AppConfig {
  jwtSecret?: string;
  backupDir?: string | null;
  retentionDays?: number;
  [key: string]: unknown;
}

export interface ResolvedBackupSettings {
  backupDir: string;
  retentionDays: number;
  isDefaultDir: boolean;
}

export function getDataDir(override?: string): string {
  const candidate =
    override?.trim() ||
    process.env.DATA_DIR?.trim() ||
    env.DATA_DIR?.trim() ||
    path.resolve(__dirname, '../../data');
  return path.resolve(candidate);
}

export function getConfigPath(dataDirOverride?: string): string {
  return path.join(getDataDir(dataDirOverride), 'config.json');
}

export function getDefaultBackupDir(dataDirOverride?: string): string {
  return path.join(getDataDir(dataDirOverride), 'backups');
}

export function getActiveDbPath(dataDirOverride?: string): string {
  return path.join(getDataDir(dataDirOverride), 'midata.db');
}

export function readConfig(dataDirOverride?: string): AppConfig {
  const configPath = getConfigPath(dataDirOverride);

  if (!fs.existsSync(configPath)) {
    return {};
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as AppConfig;
    }
    return {};
  } catch {
    return {};
  }
}

export function writeConfigAtomic(
  nextConfig: AppConfig,
  dataDirOverride?: string
): void {
  const dataDir = getDataDir(dataDirOverride);
  fs.mkdirSync(dataDir, { recursive: true });

  const configPath = path.join(dataDir, 'config.json');
  const tempPath = path.join(
    dataDir,
    `.config.${process.pid}.${crypto.randomUUID()}.tmp`
  );

  fs.writeFileSync(tempPath, JSON.stringify(nextConfig, null, 2), 'utf8');

  try {
    fs.renameSync(tempPath, configPath);
  } catch (error) {
    // En Windows, si un antivirus bloquea momentáneamente renameSync, limpiamos el temporal
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch {
      // ignorar error de limpieza
    }
    throw error;
  }
}

export function updateConfig(
  patch: Partial<AppConfig>,
  dataDirOverride?: string
): AppConfig {
  const current = readConfig(dataDirOverride);
  const next: AppConfig = {
    ...current,
    ...patch,
  };

  for (const key of Object.keys(patch)) {
    if (patch[key] === undefined) {
      delete next[key];
    }
  }

  writeConfigAtomic(next, dataDirOverride);
  return next;
}

export function resolveBackupSettings(
  dataDirOverride?: string
): ResolvedBackupSettings {
  const dataDir = getDataDir(dataDirOverride);
  const defaultDir = path.join(dataDir, 'backups');
  const config = readConfig(dataDir);

  const rawBackupDir =
    typeof config.backupDir === 'string' && config.backupDir.trim().length > 0
      ? path.resolve(config.backupDir.trim())
      : null;

  const isSameAsDefault = rawBackupDir
    ? normalizePathForCompare(rawBackupDir) === normalizePathForCompare(defaultDir)
    : true;

  const rawRetention = config.retentionDays;
  const retentionDays =
    typeof rawRetention === 'number' &&
    Number.isInteger(rawRetention) &&
    rawRetention >= MIN_RETENTION_DAYS &&
    rawRetention <= MAX_RETENTION_DAYS
      ? rawRetention
      : DEFAULT_RETENTION_DAYS;

  return {
    backupDir: rawBackupDir ?? defaultDir,
    retentionDays,
    isDefaultDir: isSameAsDefault,
  };
}

export function normalizePathForCompare(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
