import fs from 'fs';
import os from 'os';
import path from 'path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrap } from '../../config/bootstrap';
import { prisma } from '../../config/prisma';
import { saveBatchCapturePage } from '../batches/capture.service';
import { updateLoanAmountSchema } from './affiliates.schema';
import {
  exportBatchContactsToExcel,
  exportBatchCrmToExcel,
  exportBatchToExcel,
  getAffiliateDetailById,
  listBatchRecords,
  resolveExportPersonalData,
  updateLoanImporte,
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

  it('persists tipoPension from selected solsPensionLabel row and does not overwrite it on Datos Solicitante capture', async () => {
    const admin = await prisma.user.findFirstOrThrow();
    const pensionBatch = await prisma.databaseBatch.create({
      data: {
        name: 'Lote Tipo Pension',
        fileName: 'pension.xlsx',
        totalRecords: 1,
        createdById: admin.id,
      },
    });
    const affiliate = await prisma.affiliate.create({
      data: {
        batchId: pensionBatch.id,
        rowNumber: 1,
        nss: '11223344556',
        curp: 'DDDD700101HNLXXX04',
        apellidoPaterno: 'ORIG_PAT',
        apellidoMaterno: 'ORIG_MAT',
        nombre: 'ORIG_NOM',
      },
    });

    const htmlAfiliado = `
      <html><body>
        <input type="hidden" name="nss" value="1122334455">
        <input type="hidden" name="verificador" value="6">
        <div id="solsPensionLabel">
          <table>
            <tr>
              <th>N&uacute;mero<br>de Solicitud</th>
              <th>R&eacute;gimen</th>
              <th>Rama</th>
              <th>Tipo de<br>Pensi&oacute;n</th>
              <th>Estado</th>
              <th>Incidencia</th>
              <th>Fecha de<br>Solicitud</th>
              <th>Ver Detalle</th>
            </tr>
            <tr>
              <td>01</td><td>73</td><td>IV</td><td>VI</td><td>ACEPTADA</td><td>VG</td><td>10/01/2022</td>
              <td><a onclick="detalleSolicitudesPension('01')">Ver</a></td>
            </tr>
            <tr>
              <td>02</td><td>73</td><td>IV</td><td>CE</td><td>ACEPTADA</td><td>VG</td><td>05/10/2026</td>
              <td><a onclick="detalleSolicitudesPension('02')">Ver</a></td>
            </tr>
          </table>
        </div>
        <table>
          <tr><th>Grupo</th><th>Régimen</th><th>Rama</th><th>Tipo Pensión</th><th>Periodo</th></tr>
          <tr>
            <td>01</td><td>73</td><td>IV</td><td>VE - VEJEZ</td><td>Octubre - 2026</td>
            <td><img onclick="detallePagoNomina('999','11223344556','202610','01');"></td>
          </tr>
        </table>
      </body></html>
    `;

    await saveBatchCapturePage(pensionBatch.id, 'afiliado', [
      { affiliateId: affiliate.id, rawText: htmlAfiliado },
    ]);

    const solicitanteText =
      'Datos del Solicitante\n' +
      'Apellido Paterno:\tApellido Materno:\tNombre(s):\n' +
      'NUEVO\tSOLICITANTE\tMARIA\n' +
      'Sexo:\t \tUMF Control:\n' +
      'FEMENINO\t\t19 - UMF 19\n' +
      'Entidad:\t \tTeléfono:\n' +
      'NUEVO LEÓN\t \t(81) 55551234';

    await saveBatchCapturePage(pensionBatch.id, 'solicitante', [
      { affiliateId: affiliate.id, rawText: solicitanteText },
    ]);

    const uiRecords = await listBatchRecords({
      batchId: pensionBatch.id,
      search: '',
      filter: 'todos',
      page: 1,
      limit: 20,
    });
    expect(uiRecords.items[0].tipoPension).toBe('CE');

    const { buffer } = await exportBatchToExcel(pensionBatch.id);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet('Afiliados')!;
    expect(sheet.getRow(2).getCell(2).value).toBe('CE');
    expect(sheet.getRow(2).getCell(6).value).toBe('NUEVO');
    expect(sheet.getRow(2).getCell(7).value).toBe('SOLICITANTE');
    expect(sheet.getRow(2).getCell(8).value).toBe('MARIA');
    expect(sheet.getRow(2).getCell(9).value).toBe('FEMENINO');
  });

  it('removes the 3 summary columns from Hoja 1, shifts loans to col 17, and builds Hoja 2 "Detalle concepto" with structured rows and legacy fallback', async () => {
    const admin = await prisma.user.findFirstOrThrow();
    const batch = await prisma.databaseBatch.create({
      data: {
        name: 'Lote Dos Hojas',
        fileName: 'dos_hojas.xlsx',
        totalRecords: 3,
        createdById: admin.id,
      },
    });

    // Afiliado 1: capturado vía saveBatchCapturePage (crea filas estructuradas en ConceptDetail) + préstamo
    const affStructured = await prisma.affiliate.create({
      data: {
        batchId: batch.id,
        rowNumber: 1,
        nss: '03644912291',
        curp: 'AAAA900101HNLXXX01',
        apellidoPaterno: 'AFI_PAT',
        apellidoMaterno: 'AFI_MAT',
        nombre: 'AFI_NOM',
        solicitanteApellidoPaterno: 'SAENZ',
        solicitanteApellidoMaterno: 'LOZANO',
        solicitanteNombre: 'RAFAEL',
        solicitanteSexo: 'MASCULINO',
        tipoPension: 'CE',
      },
    });

    await prisma.loan.create({
      data: {
        affiliateId: affStructured.id,
        financiera: 'BANCO MULTIVA',
        contrato: 'C-500',
        estado: 'PRESTAMO OTORGADO',
        fechaAlta: new Date('2025-07-23T00:00:00.000Z'),
        importePrestamo: '46606.20',
        descuentoMensual: '776.77',
        saldoPendiente: '34177.88',
      },
    });

    const detalleSample =
      'Detalle Concepto\n' +
      'Grupo Familiar  Concepto    Componente  Fecha Inicial   Fecha Final Porcentaje  Dias    Importe\n' +
      '01  002 - AGUINALDO 00  01/11/2026  30/11/2026  100 30  $ 5,731.79\n' +
      '01  301 - PRESTAMO  00  01/11/2026  30/11/2026  0   0   -$ 536.68\n' +
      '01  013 - PAGO ORDINARIO    00  01/11/2026  30/11/2026  100 30  $ 5,731.79\n' +
      '01  007 - A. ASIST. 164-IV O V  00  01/11/2026  30/11/2026  15  30  $ 859.77\n' +
      'TOTAL CONCEPTO GLOBAL $ 11,786.67';

    await saveBatchCapturePage(batch.id, 'concepto', [
      { affiliateId: affStructured.id, rawText: detalleSample },
    ]);

    // Afiliado 2: sin conceptos (debe omitirse de Hoja 2)
    await prisma.affiliate.create({
      data: {
        batchId: batch.id,
        rowNumber: 2,
        nss: '33816283635',
        curp: 'BBBB800202HNLXXX02',
        solicitanteApellidoPaterno: 'SIN',
        solicitanteNombre: 'CONCEPTOS',
      },
    });

    // Afiliado 3: registro previo (solo rawDetalleConcepto, sin filas en ConceptDetail)
    await prisma.affiliate.create({
      data: {
        batchId: batch.id,
        rowNumber: 3,
        nss: '09988776655',
        curp: 'CCCC750303HNLXXX03',
        solicitanteApellidoPaterno: 'PEREZ',
        solicitanteApellidoMaterno: 'RUIZ',
        solicitanteNombre: 'ANA',
        rawDetalleConcepto:
          'Grupo Familiar\tConcepto\tComponente\tFecha Inicial\tFecha Final\tPorcentaje\tDias\tImporte\n' +
          '02\t013 - PAGO ORDINARIO\t01\t01/12/2026\t31/12/2026\t100\t30\t$ 4,000.00\n' +
          'TOTAL CONCEPTO GLOBAL $ 4,000.00',
        totalConceptoGlobal: null,
      },
    });

    const { buffer } = await exportBatchToExcel(batch.id);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

    // Verificar Hoja 1 ("Afiliados"): 16 columnas fijas + 5 de préstamo = 21 columnas
    const sheet1 = workbook.getWorksheet('Afiliados')!;
    const h1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map(
      (c) => sheet1.getRow(1).getCell(c).value
    );
    expect(h1).toEqual([
      'ID',
      'Pensión',
      'Prest.',
      'NSS',
      'CURP',
      'Apellido Paterno',
      'Apellido Materno',
      'Nombre(s)',
      'Sexo',
      'Dirección',
      'Colonia',
      'C.P.',
      'Delegación o Municipio',
      'Estado',
      'Teléfono',
      'Correo electrónico',
      'PRÉSTAMO 1 - Financiera',
      'PRÉSTAMO 1 - Fecha alta',
      'PRÉSTAMO 1 - Importe préstamo',
      'PRÉSTAMO 1 - Desc. mensual',
      'PRÉSTAMO 1 - Saldo pte.',
    ]);
    expect(sheet1.getRow(2).getCell(17).value).toBe('BANCO MULTIVA');
    expect(sheet1.getRow(2).getCell(19).value).toBe(46606.2);

    // Verificar Hoja 2 ("Detalle concepto"): exactamente 12 columnas
    const sheet2 = workbook.getWorksheet('Detalle concepto')!;
    expect(sheet2).toBeDefined();
    const h2 = Array.from({ length: 12 }, (_v, idx) =>
      sheet2.getRow(1).getCell(idx + 1).value
    );
    expect(h2).toEqual([
      'CURP',
      'NSS',
      'Nombre completo',
      'Grupo Familiar',
      'Concepto',
      'Componente',
      'Fecha Inicial',
      'Fecha Final',
      'Porcentaje',
      'Dias',
      'Importe',
      'Total Concepto Global',
    ]);

    // 4 filas del afiliado 1 + 1 fila legacy del afiliado 3 = 5 filas de datos (header = fila 1)
    expect(sheet2.rowCount).toBe(6);

    // Validar fila 2 (002 - AGUINALDO)
    const r2 = sheet2.getRow(2);
    expect(r2.getCell(1).value).toBe('AAAA900101HNLXXX01');
    expect(r2.getCell(2).value).toBe('03644912291');
    expect(r2.getCell(2).numFmt).toBe('@');
    expect(r2.getCell(3).value).toBe('SAENZ LOZANO RAFAEL');
    expect(r2.getCell(4).value).toBe('01');
    expect(r2.getCell(4).numFmt).toBe('@');
    expect(r2.getCell(5).value).toBe('002 - AGUINALDO');
    expect(r2.getCell(6).value).toBe('00');
    expect(r2.getCell(6).numFmt).toBe('@');
    expect(typeof r2.getCell(9).value).toBe('number');
    expect(r2.getCell(9).value).toBe(100);
    expect(typeof r2.getCell(10).value).toBe('number');
    expect(r2.getCell(10).value).toBe(30);
    expect(typeof r2.getCell(11).value).toBe('number');
    expect(r2.getCell(11).value).toBe(5731.79);
    expect(typeof r2.getCell(12).value).toBe('number');
    expect(r2.getCell(12).value).toBe(11786.67);

    // Validar fila 3 (negativo -$ 536.68) y repetición de Total Concepto Global
    const r3 = sheet2.getRow(3);
    expect(r3.getCell(5).value).toBe('301 - PRESTAMO');
    expect(typeof r3.getCell(11).value).toBe('number');
    expect(r3.getCell(11).value).toBe(-536.68);
    expect(r3.getCell(12).value).toBe(11786.67);

    // Validar fila 5 (007 - A. ASIST. 164-IV O V sin truncar)
    expect(sheet2.getRow(5).getCell(5).value).toBe('007 - A. ASIST. 164-IV O V');
    expect(sheet2.getRow(5).getCell(12).value).toBe(11786.67);

    // Validar fila 6 (respaldo legacy desde rawDetalleConcepto)
    const r6 = sheet2.getRow(6);
    expect(r6.getCell(2).value).toBe('09988776655');
    expect(r6.getCell(3).value).toBe('PEREZ RUIZ ANA');
    expect(r6.getCell(4).value).toBe('02');
    expect(r6.getCell(6).value).toBe('01');
    expect(r6.getCell(11).value).toBe(4000);
    expect(r6.getCell(12).value).toBe(4000);
  });

  it('applies incremental ConceptDetail migration cleanly on an older SQLite database via bootstrap()', async () => {
    const legacyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midata-legacy-mig-'));
    const legacyDataDir = path.join(legacyRoot, 'data');
    const tempMigrationsDir = path.join(legacyRoot, 'migrations');
    const fullMigrationsDir = path.resolve(
      __dirname,
      '../../../prisma/migrations'
    );

    try {
      // Crear BD con únicamente las primeras 2 migraciones (sin ConceptDetail)
      fs.mkdirSync(tempMigrationsDir, { recursive: true });
      for (const entry of fs.readdirSync(fullMigrationsDir)) {
        if (entry === '20261228113000_add_concept_details') {
          continue;
        }
        const src = path.join(fullMigrationsDir, entry);
        if (fs.statSync(src).isDirectory()) {
          fs.cpSync(src, path.join(tempMigrationsDir, entry), { recursive: true });
        }
      }

      await bootstrap({ dataDir: legacyDataDir, migrationsDir: tempMigrationsDir });
      const admin = await prisma.user.findFirstOrThrow();
      const oldBatch = await prisma.databaseBatch.create({
        data: {
          name: 'Lote Antiguo',
          fileName: 'old.xlsx',
          totalRecords: 1,
          createdById: admin.id,
        },
      });
      await prisma.$executeRawUnsafe(
        `INSERT INTO "Affiliate" ("batchId", "rowNumber", "nss", "apellidoPaterno", "nombre", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)`,
        oldBatch.id,
        1,
        '55566677788',
        'HISTORICO',
        'UNO',
        new Date().toISOString()
      );

      // Ejecutar bootstrap() ahora con TODAS las migraciones (incluyendo ConceptDetail)
      const secondBoot = await bootstrap({
        dataDir: legacyDataDir,
        migrationsDir: fullMigrationsDir,
      });
      expect(secondBoot.migrationsApplied).toContain(
        '20261228113000_add_concept_details'
      );

      // Confirmar que los datos previos siguen intactos
      const kept = await prisma.affiliate.findFirst({
        where: { nss: '55566677788' },
      });
      expect(kept?.apellidoPaterno).toBe('HISTORICO');
    } finally {
      // Restaurar conexión Prisma antes de borrar el directorio temporal en Windows
      await bootstrap({ dataDir });
      fs.rmSync(legacyRoot, { recursive: true, force: true });
    }
  });

  it('exposes conceptDetails (ordered by sortOrder) and numeric totalConceptoGlobal in detail API with rawDetalleConcepto fallback', async () => {
    const admin = await prisma.user.findFirstOrThrow();
    const detailBatch = await prisma.databaseBatch.create({
      data: {
        name: 'Lote Detail API',
        fileName: 'detail.xlsx',
        totalRecords: 3,
        createdById: admin.id,
      },
    });

    // 1) Estructurado en ConceptDetail
    const aff1 = await prisma.affiliate.create({
      data: {
        batchId: detailBatch.id,
        rowNumber: 1,
        nss: '03644912291',
        totalConceptoGlobal: '11786.67',
        conceptDetails: {
          create: [
            {
              sortOrder: 1,
              grupoFamiliar: '01',
              concepto: '301 - PRESTAMO',
              componente: '00',
              fechaInicial: '01/11/2026',
              fechaFinal: '30/11/2026',
              porcentaje: '0',
              dias: '0',
              importe: '-536.68',
            },
            {
              sortOrder: 0,
              grupoFamiliar: '01',
              concepto: '002 - AGUINALDO',
              componente: '00',
              fechaInicial: '01/11/2026',
              fechaFinal: '30/11/2026',
              porcentaje: '100',
              dias: '30',
              importe: '5731.79',
            },
          ],
        },
      },
    });

    // 2) Legacy: solo rawDetalleConcepto, sin filas en ConceptDetail
    const affLegacy = await prisma.affiliate.create({
      data: {
        batchId: detailBatch.id,
        rowNumber: 2,
        nss: '09988776655',
        totalConceptoGlobal: null,
        rawDetalleConcepto:
          'Grupo Familiar\tConcepto\tComponente\tFecha Inicial\tFecha Final\tPorcentaje\tDias\tImporte\n' +
          '02\t013 - PAGO ORDINARIO\t00\t01/12/2026\t31/12/2026\t100\t30\t$ 4,000.00\n' +
          'TOTAL CONCEPTO GLOBAL $ 4,000.00',
      },
    });

    // 3) Sin conceptos
    const affEmpty = await prisma.affiliate.create({
      data: {
        batchId: detailBatch.id,
        rowNumber: 3,
        nss: '11122233344',
      },
    });

    const d1 = await getAffiliateDetailById(aff1.id);
    expect(typeof d1.totalConceptoGlobal).toBe('number');
    expect(d1.totalConceptoGlobal).toBe(11786.67);
    expect(d1.conceptDetails).toHaveLength(2);
    // Ordenado estrictamente por sortOrder ASC
    expect(d1.conceptDetails[0]).toEqual({
      grupoFamiliar: '01',
      concepto: '002 - AGUINALDO',
      componente: '00',
      fechaInicial: '01/11/2026',
      fechaFinal: '30/11/2026',
      porcentaje: 100,
      dias: 30,
      importe: 5731.79,
    });
    expect(d1.conceptDetails[1].importe).toBe(-536.68);
    expect(typeof d1.conceptDetails[1].porcentaje).toBe('number');
    expect(typeof d1.conceptDetails[1].dias).toBe('number');
    expect(typeof d1.conceptDetails[1].importe).toBe('number');

    const dLegacy = await getAffiliateDetailById(affLegacy.id);
    expect(dLegacy.totalConceptoGlobal).toBe(4000);
    expect(dLegacy.conceptDetails).toHaveLength(1);
    expect(dLegacy.conceptDetails[0].grupoFamiliar).toBe('02');
    expect(dLegacy.conceptDetails[0].componente).toBe('00');
    expect(typeof dLegacy.conceptDetails[0].importe).toBe('number');

    const dEmpty = await getAffiliateDetailById(affEmpty.id);
    expect(dEmpty.totalConceptoGlobal).toBeNull();
    expect(dEmpty.conceptDetails).toEqual([]);

    // Confirmar que listBatchRecords (fuente del botón Ver en UI) también lo incluye
    const list = await listBatchRecords({
      batchId: detailBatch.id,
      search: '',
      filter: 'todos',
      page: 1,
      limit: 20,
    });
    const listItem1 = list.items.find((item) => item.id === aff1.id)!;
    expect(listItem1.totalConceptoGlobal).toBe(11786.67);
    expect(listItem1.conceptDetails).toHaveLength(2);
    expect(listItem1.conceptDetails[0].concepto).toBe('002 - AGUINALDO');
  });

  it('stores null importePrestamo on capture, preserves manually edited amount on re-capture, validates Zod null/"", and exports blank cells in Full/CRM', async () => {
    // Validación Zod (no coercionar "" a 0)
    expect(updateLoanAmountSchema.parse({ importePrestamo: null })).toEqual({
      importePrestamo: null,
    });
    expect(updateLoanAmountSchema.parse({ importePrestamo: '' })).toEqual({
      importePrestamo: null,
    });
    expect(updateLoanAmountSchema.parse({ importePrestamo: '   ' })).toEqual({
      importePrestamo: null,
    });
    expect(updateLoanAmountSchema.parse({ importePrestamo: 0 })).toEqual({
      importePrestamo: 0,
    });
    expect(updateLoanAmountSchema.parse({ importePrestamo: '12500.5' })).toEqual({
      importePrestamo: 12500.5,
    });
    expect(
      updateLoanAmountSchema.safeParse({ importePrestamo: -1 }).success
    ).toBe(false);
    expect(
      updateLoanAmountSchema.safeParse({ importePrestamo: 'abc' }).success
    ).toBe(false);

    const admin = await prisma.user.findFirstOrThrow();
    const loanBatch = await prisma.databaseBatch.create({
      data: {
        name: 'Lote Importe Nullable',
        fileName: 'nullable_loan.xlsx',
        totalRecords: 1,
        createdById: admin.id,
      },
    });
    const aff = await prisma.affiliate.create({
      data: {
        batchId: loanBatch.id,
        rowNumber: 1,
        nss: '03644912299',
        curp: 'ZZZZ700101HNLXXX09',
      },
    });

    const buildLoanHtml = (includeSecondLoan: boolean) => `
      <html><body>
        <input type="hidden" name="nss" value="0364491229">
        <input type="hidden" name="verificador" value="9">
        <table>
          <tr>
            <th>Entidad Financiera</th><th>Número de Contrato</th><th>Estado del Préstamo</th>
            <th>Fecha Alta</th><th>Importe Préstamo Con Intereses</th><th>Descuento Mensual</th><th>Saldo Pendiente</th>
          </tr>
          <tr>
            <td>BANCO UNO</td><td>C-EDIT</td><td>Préstamo otorgado</td>
            <td>23/07/2025</td><td>$175.267,20</td><td>$776,77</td><td>$34.177,88</td>
          </tr>
          ${
            includeSecondLoan
              ? `<tr>
                  <td>BANCO DOS</td><td>C-NEW</td><td>Préstamo en recuperación</td>
                  <td>10/08/2025</td><td>$90.000,00</td><td>$1.500,00</td><td>$60.000,00</td>
                </tr>`
              : ''
          }
        </table>
      </body></html>
    `;

    // 1) Captura inicial -> importePrestamo siempre null aunque SISTRAP traiga $175.267,20
    await saveBatchCapturePage(loanBatch.id, 'afiliado', [
      { affiliateId: aff.id, rawText: buildLoanHtml(false) },
    ]);

    let detail = await getAffiliateDetailById(aff.id);
    expect(detail.loans).toHaveLength(1);
    expect(detail.loans[0].importePrestamo).toBeNull();
    expect(detail.loans[0].descuentoMensual).toBe(776.77);

    // Exportar con importe null -> celda vacía con formato moneda en Completo, y {nss}-{AAMMDD} en CRM
    const fullNull = await exportBatchToExcel(loanBatch.id);
    const wbFullNull = new ExcelJS.Workbook();
    await wbFullNull.xlsx.load(fullNull.buffer as unknown as ArrayBuffer);
    const s1Null = wbFullNull.getWorksheet('Afiliados')!;
    expect(s1Null.getRow(2).getCell(19).value).toBeNull();
    expect(s1Null.getRow(2).getCell(19).numFmt).toBe('$ #,##0.00');

    const crmNull = await exportBatchCrmToExcel(loanBatch.id);
    const wbCrmNull = new ExcelJS.Workbook();
    await wbCrmNull.xlsx.load(crmNull.buffer as unknown as ArrayBuffer);
    const sCrmNull = wbCrmNull.getWorksheet('Hoja1')!;
    expect(sCrmNull.getRow(2).getCell(1).value).toBe('03644912299-250723');
    expect(sCrmNull.getRow(2).getCell(5).value).toBeNull();

    // 2) Editar manualmente importePrestamo del préstamo C-EDIT vía updateLoanImporte
    const edited = await updateLoanImporte(detail.loans[0].id, 46606.2);
    expect(edited.importePrestamo).toBe(46606.2);

    // 3) Re-capturar agregando un segundo préstamo -> C-EDIT conserva 46606.2, C-NEW queda en null
    await saveBatchCapturePage(loanBatch.id, 'afiliado', [
      { affiliateId: aff.id, rawText: buildLoanHtml(true) },
    ]);

    detail = await getAffiliateDetailById(aff.id);
    expect(detail.loans).toHaveLength(2);
    const loanEdited = detail.loans.find((l) => l.contrato === 'C-EDIT')!;
    const loanNew = detail.loans.find((l) => l.contrato === 'C-NEW')!;
    expect(loanEdited.importePrestamo).toBe(46606.2);
    expect(loanNew.importePrestamo).toBeNull();

    // Exportar CRM con ambos -> primero con amountCode + result=108, segundo sin sufijo y amount null
    const crmMixed = await exportBatchCrmToExcel(loanBatch.id);
    const wbCrmMixed = new ExcelJS.Workbook();
    await wbCrmMixed.xlsx.load(crmMixed.buffer as unknown as ArrayBuffer);
    const sCrmMixed = wbCrmMixed.getWorksheet('Hoja1')!;
    expect(sCrmMixed.getRow(2).getCell(1).value).toBe('03644912299-250723-466062');
    expect(sCrmMixed.getRow(2).getCell(5).value).toBe(46606.2);
    expect(sCrmMixed.getRow(2).getCell(8).value).toMatchObject({
      result: 108,
    });
    expect(sCrmMixed.getRow(3).getCell(1).value).toBe('03644912299-250810');
    expect(sCrmMixed.getRow(3).getCell(5).value).toBeNull();

    // Permitir limpiar de vuelta a null con PATCH
    const cleared = await updateLoanImporte(loanEdited.id, null);
    expect(cleared.importePrestamo).toBeNull();
  });

  it('applies make_loan_importe_nullable migration cleanly via bootstrap() preserving existing loans', async () => {
    const legacyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midata-loan-mig-'));
    const legacyDataDir = path.join(legacyRoot, 'data');
    const tempMigrationsDir = path.join(legacyRoot, 'migrations');
    const fullMigrationsDir = path.resolve(
      __dirname,
      '../../../prisma/migrations'
    );

    try {
      fs.mkdirSync(tempMigrationsDir, { recursive: true });
      for (const entry of fs.readdirSync(fullMigrationsDir)) {
        if (entry === '20261228141500_make_loan_importe_nullable') {
          continue;
        }
        const src = path.join(fullMigrationsDir, entry);
        if (fs.statSync(src).isDirectory()) {
          fs.cpSync(src, path.join(tempMigrationsDir, entry), { recursive: true });
        }
      }

      await bootstrap({ dataDir: legacyDataDir, migrationsDir: tempMigrationsDir });
      const admin = await prisma.user.findFirstOrThrow();
      const oldBatch = await prisma.databaseBatch.create({
        data: {
          name: 'Lote Loan Viejo',
          fileName: 'old_loan.xlsx',
          totalRecords: 1,
          createdById: admin.id,
        },
      });
      const oldAff = await prisma.affiliate.create({
        data: {
          batchId: oldBatch.id,
          rowNumber: 1,
          nss: '77788899900',
        },
      });
      await prisma.$executeRawUnsafe(
        `INSERT INTO "Loan" ("affiliateId", "financiera", "contrato", "estado", "fechaAlta", "importePrestamo", "descuentoMensual", "saldoPendiente") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        oldAff.id,
        'BANCO LEGACY',
        'C-LEG',
        'PRESTAMO OTORGADO',
        new Date('2024-05-01T00:00:00.000Z').toISOString(),
        120000,
        2000,
        80000
      );

      const migrated = await bootstrap({
        dataDir: legacyDataDir,
        migrationsDir: fullMigrationsDir,
      });
      expect(migrated.migrationsApplied).toContain(
        '20261228141500_make_loan_importe_nullable'
      );

      const preserved = await prisma.loan.findFirstOrThrow({
        where: { contrato: 'C-LEG' },
      });
      expect(Number(preserved.importePrestamo)).toBe(120000);

      // Verificar que ahora sí acepta importePrestamo = null
      const nullLoan = await prisma.loan.create({
        data: {
          affiliateId: oldAff.id,
          financiera: 'BANCO NULL',
          contrato: 'C-NULL',
          estado: 'PRESTAMO OTORGADO',
          fechaAlta: new Date('2025-01-01T00:00:00.000Z'),
          importePrestamo: null,
          descuentoMensual: '500.00',
          saldoPendiente: '10000.00',
        },
      });
      expect(nullLoan.importePrestamo).toBeNull();
    } finally {
      await bootstrap({ dataDir });
      fs.rmSync(legacyRoot, { recursive: true, force: true });
    }
  });
});
