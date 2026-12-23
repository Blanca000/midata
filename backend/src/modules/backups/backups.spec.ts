import fs from 'fs';
import os from 'os';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrap } from '../../config/bootstrap';
import {
  getDefaultBackupDir,
  readConfig,
  updateConfig,
} from '../../config/config-store';
import { prisma } from '../../config/prisma';
import {
  createBackup,
  formatLocalDate,
  listBackups,
  runAutoBackup,
  updateBackupSettings,
  validateSqliteBackup,
} from './backups.service';

describe('backups module', () => {
  let tempRoot: string;
  let dataDir: string;
  let activeDbPath: string;
  let originalJwtSecret: string;
  let batchId: number;

  beforeAll(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midata-backups-test-'));
    dataDir = path.join(tempRoot, 'data');

    // Asegurar entorno limpio para probar generación/persistencia de jwtSecret
    delete process.env.JWT_SECRET;
    delete process.env.SEED_ADMIN_USER;
    delete process.env.SEED_ADMIN_PASSWORD;

    const boot = await bootstrap({ dataDir });
    activeDbPath = boot.dbPath;
    originalJwtSecret = String(readConfig(dataDir).jwtSecret ?? '');

    const admin = await prisma.user.findFirstOrThrow();
    const batch = await prisma.databaseBatch.create({
      data: {
        name: 'Lote Respaldo Test',
        fileName: 'respaldo_test.xlsx',
        totalRecords: 1,
        createdById: admin.id,
      },
    });
    batchId = batch.id;

    const affiliate = await prisma.affiliate.create({
      data: {
        batchId: batch.id,
        rowNumber: 1,
        nss: '03644912291',
        curp: 'TEST900101HNLXXX01',
        apellidoPaterno: 'PEREZ',
        apellidoMaterno: 'LOPEZ',
        nombre: 'JUAN',
        liquidezEfectiva: '12323.35',
      },
    });

    await prisma.loan.create({
      data: {
        affiliateId: affiliate.id,
        financiera: 'BANCO TEST',
        contrato: 'C-001',
        estado: 'PRESTAMO OTORGADO',
        fechaAlta: new Date('2024-12-20T00:00:00.000Z'),
        importePrestamo: '46606.20',
        descuentoMensual: '776.77',
        saldoPendiente: '34177.88',
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect().catch(() => undefined);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('createBackup creates parent dirs, escapes single quotes, overwrites target, and keeps data intact', async () => {
    const quotedDir = path.join(tempRoot, "carpeta's backup", 'sub');
    const targetPath = path.join(quotedDir, 'manual.db');

    // Escribir archivo previo para comprobar sobrescritura limpia
    fs.mkdirSync(quotedDir, { recursive: true });
    fs.writeFileSync(targetPath, 'contenido viejo', 'utf8');

    const result = await createBackup(targetPath);
    expect(result.filePath).toBe(path.resolve(targetPath));
    expect(result.sizeBytes).toBeGreaterThan(0);
    expect(fs.existsSync(targetPath)).toBe(true);

    const validation = await validateSqliteBackup(targetPath);
    expect(validation).toMatchObject({
      valid: true,
      integrityCheck: 'ok',
      batchesCount: 1,
      affiliatesCount: 1,
      loansCount: 1,
      usersCount: 1,
    });
    expect(batchId).toBeGreaterThan(0);
  });

  it('createBackup refuses to overwrite active midata.db (case-insensitive on Windows)', async () => {
    const candidate =
      process.platform === 'win32'
        ? activeDbPath.toUpperCase()
        : activeDbPath;

    await expect(createBackup(candidate)).rejects.toThrow(/midata\.db/i);
    expect(fs.existsSync(activeDbPath)).toBe(true);
  });

  it('validateSqliteBackup rejects missing file, plain text/corrupt file, and SQLite without midata tables', async () => {
    const missingResult = await validateSqliteBackup(
      path.join(tempRoot, 'no-existe.db')
    );
    expect(missingResult.valid).toBe(false);

    const txtPath = path.join(tempRoot, 'fake.db');
    fs.writeFileSync(txtPath, 'esto no es una base de datos sqlite', 'utf8');
    const corruptResult = await validateSqliteBackup(txtPath);
    expect(corruptResult.valid).toBe(false);
    if (!corruptResult.valid) {
      expect(corruptResult.reason).toMatch(/cabecera|SQLite/i);
    }

    // Crear un archivo SQLite válido pero sin las tablas de midata
    const otherDbPath = path.join(tempRoot, 'other-schema.db');
    const otherClient = new PrismaClient({
      datasources: { db: { url: `file:${otherDbPath.replace(/\\/g, '/')}` } },
    });
    try {
      await otherClient.$executeRawUnsafe(
        'CREATE TABLE IF NOT EXISTS "OtherTable" ("id" INTEGER PRIMARY KEY, "name" TEXT);'
      );
    } finally {
      await otherClient.$disconnect();
    }

    const wrongSchemaResult = await validateSqliteBackup(otherDbPath);
    expect(wrongSchemaResult.valid).toBe(false);
    if (!wrongSchemaResult.valid) {
      expect(wrongSchemaResult.missingTables).toEqual([
        'User',
        'DatabaseBatch',
        'Affiliate',
        'Loan',
      ]);
    }
  });

  it('updateBackupSettings persists backupDir and retentionDays without losing jwtSecret, and supports backupDir: null', () => {
    const customDir = path.join(tempRoot, 'custom-backups');

    const updated = updateBackupSettings({
      backupDir: customDir,
      retentionDays: 3,
    });
    expect(updated.backupDir).toBe(path.resolve(customDir));
    expect(updated.retentionDays).toBe(3);
    expect(updated.isDefaultDir).toBe(false);

    const afterCustom = readConfig(dataDir);
    expect(afterCustom.jwtSecret).toBe(originalJwtSecret);
    expect(afterCustom.retentionDays).toBe(3);

    // Validaciones de límites y carpeta no escribible (archivo existente en lugar de carpeta)
    expect(() => updateBackupSettings({ retentionDays: 0 })).toThrow();
    expect(() => updateBackupSettings({ retentionDays: 91 })).toThrow();

    const fileInsteadOfDir = path.join(tempRoot, 'archivo-bloqueo.txt');
    fs.writeFileSync(fileInsteadOfDir, 'x', 'utf8');
    expect(() => updateBackupSettings({ backupDir: fileInsteadOfDir })).toThrow();

    // Resetear backupDir a null restaura la carpeta por defecto preservando jwtSecret y retentionDays
    const reset = updateBackupSettings({ backupDir: null });
    expect(reset.backupDir).toBe(getDefaultBackupDir(dataDir));
    expect(reset.isDefaultDir).toBe(true);
    expect(reset.retentionDays).toBe(3);

    const afterReset = readConfig(dataDir);
    expect(afterReset.jwtSecret).toBe(originalJwtSecret);
    expect(afterReset.backupDir).toBeUndefined();
  });

  it('runAutoBackup creates today backup idempotently, rotates oldest auto-*.db keeping latest N, and preserves other files', async () => {
    const rotDir = path.join(tempRoot, 'rotation-backups');
    fs.mkdirSync(rotDir, { recursive: true });
    updateConfig({ backupDir: rotDir, retentionDays: 3 }, dataDir);

    const today = formatLocalDate(new Date());
    // Simular 4 respaldos antiguos de días previos (ej. incluso si la PC estuvo apagada semanas)
    const oldFiles = [
      'auto-2025-01-01.db',
      'auto-2025-01-02.db',
      'auto-2025-01-03.db',
      'auto-2025-01-04.db',
    ];
    for (const name of oldFiles) {
      fs.writeFileSync(path.join(rotDir, name), 'old', 'utf8');
    }
    // Archivos que NO deben ser eliminados por la rotación
    fs.writeFileSync(path.join(rotDir, 'pre-restore-2020-01-01.db'), 'keep', 'utf8');
    fs.writeFileSync(path.join(rotDir, 'manual.midata'), 'keep', 'utf8');
    fs.writeFileSync(path.join(rotDir, 'notas.txt'), 'keep', 'utf8');

    const firstRun = await runAutoBackup();
    expect(firstRun.error).toBeUndefined();
    expect(firstRun.created).toBe(true);
    expect(firstRun.fileName).toBe(`auto-${today}.db`);
    expect(firstRun.deletedFiles.sort()).toEqual([
      'auto-2025-01-01.db',
      'auto-2025-01-02.db',
    ]);

    expect(fs.existsSync(path.join(rotDir, `auto-${today}.db`))).toBe(true);
    expect(fs.existsSync(path.join(rotDir, 'auto-2025-01-04.db'))).toBe(true);
    expect(fs.existsSync(path.join(rotDir, 'auto-2025-01-03.db'))).toBe(true);
    expect(fs.existsSync(path.join(rotDir, 'auto-2025-01-02.db'))).toBe(false);
    expect(fs.existsSync(path.join(rotDir, 'auto-2025-01-01.db'))).toBe(false);
    expect(fs.existsSync(path.join(rotDir, 'pre-restore-2020-01-01.db'))).toBe(true);
    expect(fs.existsSync(path.join(rotDir, 'manual.midata'))).toBe(true);
    expect(fs.existsSync(path.join(rotDir, 'notas.txt'))).toBe(true);

    // Segunda ejecución el mismo día debe ser idempotente
    const secondRun = await runAutoBackup();
    expect(secondRun.created).toBe(false);
    expect(secondRun.deletedFiles).toEqual([]);
  });

  it('runAutoBackup handles inaccessible backupDir without throwing', async () => {
    const fileInsteadOfDir = path.join(tempRoot, 'bad-backup-target.txt');
    fs.writeFileSync(fileInsteadOfDir, 'not a dir', 'utf8');
    updateConfig({ backupDir: fileInsteadOfDir }, dataDir);

    const result = await runAutoBackup();
    expect(result.created).toBe(false);
    expect(result.filePath).toBeNull();
    expect(typeof result.error).toBe('string');
  });

  it('listBackups filters .db/.midata and sorts newest first', () => {
    const listDir = path.join(tempRoot, 'list-backups');
    fs.mkdirSync(listDir, { recursive: true });
    updateConfig({ backupDir: listDir, retentionDays: 14 }, dataDir);

    const older = path.join(listDir, 'older.db');
    const newer = path.join(listDir, 'newer.midata');
    const ignored = path.join(listDir, 'ignore.txt');

    fs.writeFileSync(older, 'a', 'utf8');
    fs.writeFileSync(newer, 'bb', 'utf8');
    fs.writeFileSync(ignored, 'ccc', 'utf8');

    fs.utimesSync(older, new Date('2025-01-01T10:00:00Z'), new Date('2025-01-01T10:00:00Z'));
    fs.utimesSync(newer, new Date('2026-01-01T10:00:00Z'), new Date('2026-01-01T10:00:00Z'));

    const result = listBackups();
    expect(result.dirAccessible).toBe(true);
    expect(result.backupDir).toBe(path.resolve(listDir));
    expect(result.files.map((f) => f.name)).toEqual(['newer.midata', 'older.db']);
    expect(result.files[0].sizeBytes).toBe(2);
    expect(result.files[1].sizeBytes).toBe(1);
  });
});
