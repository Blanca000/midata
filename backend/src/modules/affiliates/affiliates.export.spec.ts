import fs from 'fs';
import os from 'os';
import path from 'path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrap } from '../../config/bootstrap';
import { prisma } from '../../config/prisma';
import {
  exportBatchContactsToExcel,
  exportBatchCrmToExcel,
  exportBatchToExcel,
  listBatchRecords,
  resolveExportPersonalData,
} from './affiliates.service';
import { PHONE_STATUS, RECORD_STATUS } from './status.constants';

describe('exporters use Datos del Solicitante personal fields without altering UI', () => {
  let tempRoot: string;
  let dataDir: string;
  let batchId: number;

  beforeAll(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midata-export-sol-test-'));
    dataDir = path.join(tempRoot, 'data');

    delete process.env.JWT_SECRET;
    delete process.env.SEED_ADMIN_USER;
    delete process.env.SEED_ADMIN_PASSWORD;

    await bootstrap({ dataDir });

    const admin = await prisma.user.findFirstOrThrow();
    const batch = await prisma.databaseBatch.create({
      data: {
        name: 'Lote Solicitante Export',
        fileName: 'lote_export.xlsx',
        totalRecords: 3,
        createdById: admin.id,
      },
    });
    batchId = batch.id;

    // Registro 1: tiene Datos del Solicitante distintos a los del afiliado y sin apellidoMaterno (no debe mezclar)
    const aff1 = await prisma.affiliate.create({
      data: {
        batchId,
        rowNumber: 1,
        nss: '03644912291',
        curp: 'AAAA900101HNLXXX01',
        apellidoPaterno: 'AFILIADO_PAT',
        apellidoMaterno: 'AFILIADO_MAT',
        nombre: 'AFILIADO_NOM',
        sexo: 'MASCULINO',
        solicitanteApellidoPaterno: 'SOL_PAT',
        solicitanteApellidoMaterno: null,
        solicitanteNombre: 'SOL_NOM',
        solicitanteSexo: 'FEMENINO',
        telefono: '(81) 80102534',
        phoneStatus: PHONE_STATUS.CON_TELEFONO,
        solicitanteStatus: RECORD_STATUS.PROCESADO,
      },
    });

    await prisma.loan.create({
      data: {
        affiliateId: aff1.id,
        financiera: 'BANCO MULTIVA',
        contrato: 'C-100',
        estado: 'PRESTAMO OTORGADO',
        fechaAlta: new Date('2025-07-23T00:00:00.000Z'),
        importePrestamo: '46606.20',
        descuentoMensual: '776.77',
        saldoPendiente: '34177.88',
      },
    });

    // Registro 2: SIN Datos del Solicitante capturado -> debe exportar vacío en nombre/apellidos/sexo
    await prisma.affiliate.create({
      data: {
        batchId,
        rowNumber: 2,
        nss: '33816283635',
        curp: 'BBBB800202HNLXXX02',
        apellidoPaterno: 'SIN_SOL_PAT',
        apellidoMaterno: 'SIN_SOL_MAT',
        nombre: 'SIN_SOL_NOM',
        sexo: 'MASCULINO',
        solicitanteApellidoPaterno: null,
        solicitanteApellidoMaterno: null,
        solicitanteNombre: null,
        solicitanteSexo: null,
        rawDatosSolicitante: null,
        telefono: '(81) 21815927',
        phoneStatus: PHONE_STATUS.CON_TELEFONO,
        solicitanteStatus: RECORD_STATUS.PENDIENTE,
      },
    });

    // Registro 3: lote previo (columnas solicitante* en null pero rawDatosSolicitante poblado)
    await prisma.affiliate.create({
      data: {
        batchId,
        rowNumber: 3,
        nss: '43765827688',
        curp: 'CCCC750303HNLXXX03',
        apellidoPaterno: 'VIEJO_PAT',
        apellidoMaterno: 'VIEJO_MAT',
        nombre: 'VIEJO_NOM',
        sexo: 'FEMENINO',
        solicitanteApellidoPaterno: null,
        solicitanteApellidoMaterno: null,
        solicitanteNombre: null,
        solicitanteSexo: null,
        rawDatosSolicitante:
          'Datos del Solicitante\n' +
          'Apellido Paterno:\tApellido Materno:\tNombre(s):\n' +
          'ELIZONDO\tVERA\tERNESTO\n' +
          'Sexo:\t \tUMF Control:\n' +
          'MASCULINO\t\t28 - UMF 28 Monterrey',
        telefono: '52 8110444955',
        phoneStatus: PHONE_STATUS.CON_TELEFONO,
        solicitanteStatus: RECORD_STATUS.PROCESADO,
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect().catch(() => undefined);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('keeps UI query returning original Affiliate fields untouched', async () => {
    const records = await listBatchRecords({
      batchId,
      search: '',
      filter: 'todos',
      page: 1,
      limit: 20,
    });

    const row1 = records.items.find((r) => r.rowNumber === 1)!;
    expect(row1.apellidoPaterno).toBe('AFILIADO_PAT');
    expect(row1.apellidoMaterno).toBe('AFILIADO_MAT');
    expect(row1.nombre).toBe('AFILIADO_NOM');
    expect(row1.sexo).toBe('MASCULINO');
  });

  it('Exportar todo (Completo) uses Datos del Solicitante block, leaves uncaptured empty, and parses legacy rawDatosSolicitante', async () => {
    const { buffer } = await exportBatchToExcel(batchId);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet('Afiliados')!;

    // Row 2 = rowNumber 1 (solicitante parcial sin apellidoMaterno -> NO mezclar con AFILIADO_MAT)
    const r1 = sheet.getRow(2);
    expect(r1.getCell(6).value).toBe('SOL_PAT');
    expect(r1.getCell(7).value).toBe('');
    expect(r1.getCell(8).value).toBe('SOL_NOM');
    expect(r1.getCell(9).value).toBe('FEMENINO');

    // Row 3 = rowNumber 2 (sin Datos del Solicitante -> vacío)
    const r2 = sheet.getRow(3);
    expect(r2.getCell(6).value).toBe('');
    expect(r2.getCell(7).value).toBe('');
    expect(r2.getCell(8).value).toBe('');
    expect(r2.getCell(9).value).toBe('');

    // Row 4 = rowNumber 3 (respaldo parseando rawDatosSolicitante)
    const r3 = sheet.getRow(4);
    expect(r3.getCell(6).value).toBe('ELIZONDO');
    expect(r3.getCell(7).value).toBe('VERA');
    expect(r3.getCell(8).value).toBe('ERNESTO');
    expect(r3.getCell(9).value).toBe('MASCULINO');
  });

  it('Exportar WhatChimp preserves [apellidoPaterno, apellidoMaterno, nombre] order using solicitante data', async () => {
    const { buffer } = await exportBatchContactsToExcel(batchId);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet('Contactos')!;

    expect(sheet.getRow(1).getCell(1).value).toBe('CURP');
    expect(sheet.getRow(1).getCell(2).value).toBe('Name');
    expect(sheet.getRow(1).getCell(3).value).toBe('Phone');

    expect(sheet.getRow(2).getCell(2).value).toBe('SOL_PAT SOL_NOM');
    expect(sheet.getRow(2).getCell(3).value).toBe('528180102534');

    expect(sheet.getRow(3).getCell(2).value).toBe('');
    expect(sheet.getRow(3).getCell(3).value).toBe('528121815927');

    expect(sheet.getRow(4).getCell(2).value).toBe('ELIZONDO VERA ERNESTO');
    expect(sheet.getRow(4).getCell(3).value).toBe('528110444955');
  });

  it('Exportar CRM keeps its exact 8 columns unchanged', async () => {
    const { buffer } = await exportBatchCrmToExcel(batchId);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet('Hoja1')!;

    const headers = [1, 2, 3, 4, 5, 6, 7, 8].map(
      (col) => sheet.getRow(1).getCell(col).value
    );
    expect(headers).toEqual([
      'id',
      'nss',
      'institution',
      'date',
      'amount',
      'deduote',
      'pending',
      'installments',
    ]);
    expect(sheet.getRow(2).getCell(1).value).toBe('03644912291-250723-466062');
    expect(sheet.getRow(2).getCell(2).value).toBe('03644912291');
  });

  it('resolveExportPersonalData returns empty strings when rawDatosSolicitante has no personal name/surname', () => {
    expect(
      resolveExportPersonalData({
        solicitanteApellidoPaterno: null,
        solicitanteApellidoMaterno: null,
        solicitanteNombre: null,
        solicitanteSexo: null,
        rawDatosSolicitante: 'Colonia: CENTRO\nCódigo Postal: 64000\nTeléfono: 8112345678',
      })
    ).toEqual({
      apellidoPaterno: '',
      apellidoMaterno: '',
      nombre: '',
      sexo: '',
    });
  });
});
