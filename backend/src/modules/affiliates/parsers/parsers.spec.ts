import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { PHONE_STATUS, RECORD_STATUS } from '../status.constants';
import { parseAmount } from './amount';
import {
  decodeLatin1OrUtf8,
  parseDatosAfiliado,
} from './datos-afiliado.parser';
import {
  parseDatosSolicitante,
  resolvePhoneOutcome,
} from './datos-solicitante.parser';
import { parseDetalleConcepto } from './detalle-concepto.parser';

const SAMPLE_HTML_PATH = path.resolve(
  __dirname,
  '../../../../../docs/examples/response_datos_afiliado.html'
);

describe('parseAmount', () => {
  it('parses nómina/concepto currency formats with signs', () => {
    expect(parseAmount('$ 7,722.33')).toBe(7722.33);
    expect(parseAmount('-$ 536.68')).toBe(-536.68);
    expect(parseAmount('$ -536.68')).toBe(-536.68);
    expect(parseAmount('$ 12,323.35')).toBe(12323.35);
    expect(parseAmount('$ 0.00')).toBe(0);
    expect(parseAmount('$ 1234.56')).toBe(1234.56);
  });

  it('parses préstamos HTML format (dot thousands, comma decimals)', () => {
    expect(parseAmount('$175.267,20')).toBe(175267.2);
    expect(parseAmount('$2.921,12')).toBe(2921.12);
    expect(parseAmount('$75.949,12')).toBe(75949.12);
    expect(parseAmount('-$1.250,50')).toBe(-1250.5);
  });

  it('handles empty or nullish values safely', () => {
    expect(parseAmount('')).toBe(0);
    expect(parseAmount(null)).toBe(0);
    expect(parseAmount(undefined)).toBe(0);
  });
});

describe('decodeLatin1OrUtf8', () => {
  it('decodes ISO-8859-1 buffers with Ñ and accents', () => {
    const latin1Buffer = Buffer.from('Delegación PEÑA', 'latin1');
    expect(decodeLatin1OrUtf8(latin1Buffer)).toBe('Delegación PEÑA');
  });
});

describe('parseDatosAfiliado', () => {
  it('parses the real response_datos_afiliado.html sample accurately', () => {
    const htmlBuffer = fs.readFileSync(SAMPLE_HTML_PATH);
    const parsed = parseDatosAfiliado(htmlBuffer);

    expect(parsed.nss).toBe('43725127484');
    expect(parsed.apellidoPaterno).toBe('RUBIO');
    expect(parsed.apellidoMaterno).toBe('DE LA ROSA');
    expect(parsed.nombre).toBe('JUAN');
    expect(parsed.sexo).toBe('MASCULINO');
    expect(parsed.curp).toBe('RURJ511230HTSBSN09');
    expect(parsed.delegacion).toBe('20 - NUEVO LEON');
    expect(parsed.subdelegacion).toBe('31 - SUBDELEGACION 2 NORESTE H. FF. CC.');

    expect(parsed.solicitudCount).toBe(1);
    expect(parsed.firstIdSolicitud).toBe('01');
    expect(parsed.solicitanteStatus).toBeNull();

    expect(parsed.tipoPension).toBe('CE');
    expect(parsed.latestIdPago).toBe('807760311');
    expect(parsed.latestIdPeriodo).toBe('202612');
    expect(parsed.latestIdGrupoFamiliar).toBe('01');
    expect(parsed.conceptoStatus).toBeNull();

    expect(parsed.loans).toHaveLength(1);
    const loan = parsed.loans[0];
    expect(loan.financiera).toContain('BANCO MULTIVA');
    expect(loan.contrato).toBe('01242002493-7');
    expect(loan.estado).toBe('Préstamo en recuperación');
    expect(loan.fechaAlta.toISOString().slice(0, 10)).toBe('2024-02-06');
    expect(loan.importePrestamo).toBe(175267.2);
    expect(loan.descuentoMensual).toBe(2921.12);
    expect(loan.saldoPendiente).toBe(75949.12);
  });

  it('marks SIN_DATOS and filters loans when no solicitudes, nómina or active loans exist', () => {
    const html = `
      <html><body>
        <table>
          <tr><td colspan="4">DATOS AFILIADO</td></tr>
          <tr><td>NSS:</td><td>0123456789/0</td><td>Apellido Paterno:</td><td>PE&Ntilde;A</td></tr>
          <tr><td>Apellido Materno:</td><td>G&Oacute;MEZ</td><td>Nombre(s):</td><td>MAR&Iacute;A</td></tr>
        </table>
        <table>
          <tr>
            <th>Entidad Financiera</th>
            <th>Número de Contrato</th>
            <th>Estado del Préstamo</th>
            <th>Fecha Alta</th>
            <th>Importe Préstamo Con Intereses</th>
            <th>Descuento Mensual</th>
            <th>Saldo Pendiente</th>
          </tr>
          <tr>
            <td>FINANCIERA ACTIVA</td><td>C-1</td><td>Préstamo otorgado</td><td>10/01/2025</td><td>$10.000,00</td><td>$500,00</td><td>$8.500,00</td>
          </tr>
          <tr>
            <td>FINANCIERA CERRADA</td><td>C-2</td><td>Préstamo liquidado</td><td>01/01/2022</td><td>$5.000,00</td><td>$250,00</td><td>$0,00</td>
          </tr>
        </table>
      </body></html>
    `;

    const parsed = parseDatosAfiliado(html);
    expect(parsed.nss).toBe('01234567890');
    expect(parsed.apellidoPaterno).toBe('PEÑA');
    expect(parsed.apellidoMaterno).toBe('GÓMEZ');
    expect(parsed.nombre).toBe('MARÍA');

    expect(parsed.solicitudCount).toBe(0);
    expect(parsed.firstIdSolicitud).toBeNull();
    expect(parsed.solicitanteStatus).toBe(RECORD_STATUS.SIN_DATOS);
    expect(parsed.phoneStatus).toBe(PHONE_STATUS.SIN_TELEFONO_NI_URL);
    expect(parsed.telefono).toBe('S/D');

    expect(parsed.conceptoStatus).toBe(RECORD_STATUS.SIN_DATOS);
    expect(parsed.latestIdPago).toBeNull();

    expect(parsed.loans).toHaveLength(1);
    expect(parsed.loans[0].financiera).toBe('FINANCIERA ACTIVA');
    expect(parsed.loans[0].importePrestamo).toBe(10000);
    expect(parsed.loans[0].descuentoMensual).toBe(500);
    expect(parsed.loans[0].saldoPendiente).toBe(8500);
  });

  it('recovers full 11-digit NSS from hidden inputs when visible cell drops 10th digit (SISTRAP bug)', () => {
    const htmlWithHidden = `
      <html><body>
        <form>
          <input type="hidden" name="nss" value="3381628363">
          <input type="hidden" name="verificador" value="5">
          <table>
            <tr><td colspan="4">DATOS AFILIADO</td></tr>
            <tr><td>NSS:</td><td>338162836/5</td></tr>
          </table>
        </form>
      </body></html>
    `;
    expect(parseDatosAfiliado(htmlWithHidden).nss).toBe('33816283635');

    const htmlTruncatedOnly = `
      <html><body>
        <table>
          <tr><td colspan="4">DATOS AFILIADO</td></tr>
          <tr><td>NSS:</td><td>338162836/5</td></tr>
        </table>
      </body></html>
    `;
    expect(parseDatosAfiliado(htmlTruncatedOnly).nss).toBeNull();
  });

  it('selects most recent solicitud by Fecha de Solicitud in div#solsPensionLabel', () => {
    const html = `
      <html><body>
        <input type="hidden" name="nss" value="3381628363">
        <input type="hidden" name="verificador" value="5">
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
              <td>01</td><td>73</td><td>IV</td><td>VI</td><td>TRAMITE</td><td>VG</td><td>15/03/2024</td>
              <td><a href="#" onclick="detalleSolicitudesPension('01')">Ver</a></td>
            </tr>
            <tr>
              <td>05</td><td>73</td><td>IV</td><td>  CE   \n  </td><td>TRAMITE</td><td>VG</td><td>02/01/2026</td>
              <td><a href="#" onclick="detalleSolicitudesPension('05')">Ver</a></td>
            </tr>
            <tr>
              <td>09</td><td>73</td><td>IV</td><td>IN</td><td>TRAMITE</td><td>VG</td><td>28/12/2025</td>
              <td><a href="#" onclick="detalleSolicitudesPension('09')">Ver</a></td>
            </tr>
            <tr>
              <td>10</td><td>73</td><td>IV</td><td>VE</td><td>TRAMITE</td><td>VG</td><td>31/02/2027</td>
              <td><a href="#" onclick="detalleSolicitudesPension('10')">Ver</a></td>
            </tr>
            <tr>
              <td>11</td><td>73</td><td>IV</td><td>OR</td><td>TRAMITE</td><td>VG</td><td></td>
              <td><a href="#" onclick="detalleSolicitudesPension('11')">Ver</a></td>
            </tr>
          </table>
        </div>
      </body></html>
    `;

    const parsed = parseDatosAfiliado(html);
    expect(parsed.nss).toBe('33816283635');
    expect(parsed.solicitudCount).toBe(5);
    expect(parsed.firstIdSolicitud).toBe('05');
    expect(parsed.tipoPension).toBe('CE');
  });

  it('breaks ties numerically by idSolicitud (12 > 9), handles empty/dash tipoPension as null without nomina fallback, and uses fixed index 3 without headers', () => {
    const htmlTie = `
      <html><body>
        <div id="solsPensionLabel">
          <table>
            <tr>
              <th>Número de Solicitud</th><th>Col2</th><th>Col3</th><th>Tipo de<br>Pensión</th><th>Col5</th><th>Col6</th><th>Fecha de<br>Solicitud</th><th>Ver Detalle</th>
            </tr>
            <tr>
              <td>9</td><td></td><td></td><td>VI</td><td></td><td></td><td>10/06/2026</td>
              <td><a onclick="detalleSolicitudesPension('9')">Ver</a></td>
            </tr>
            <tr>
              <td>12</td><td></td><td></td><td>IN</td><td></td><td></td><td>10/06/2026</td>
              <td><a onclick="detalleSolicitudesPension('12')">Ver</a></td>
            </tr>
            <tr>
              <td>2</td><td></td><td></td><td>CE</td><td></td><td></td><td>10/06/2026</td>
              <td><a onclick="detalleSolicitudesPension('2')">Ver</a></td>
            </tr>
          </table>
        </div>
      </body></html>
    `;
    const parsedTie = parseDatosAfiliado(htmlTie);
    expect(parsedTie.solicitudCount).toBe(3);
    expect(parsedTie.firstIdSolicitud).toBe('12');
    expect(parsedTie.tipoPension).toBe('IN');

    // Celda vacía / con guiones debe devolver null aunque RESULTADOS DE NÓMINA traiga otro valor
    const htmlEmptyPensionWithNomina = `
      <html><body>
        <div id="solsPensionLabel">
          <table>
            <tr>
              <th>Número de Solicitud</th><th>Régimen</th><th>Rama</th><th>Tipo de<br>Pensión</th><th>Estado</th><th>Incidencia</th><th>Fecha de<br>Solicitud</th>
            </tr>
            <tr>
              <td>04</td><td>73</td><td>IV</td><td>  -  </td><td></td><td></td><td>15/08/2026</td>
            </tr>
          </table>
        </div>
        <table>
          <tr><th>Grupo</th><th>Régimen</th><th>Rama</th><th>Tipo Pensión</th><th>Periodo</th></tr>
          <tr>
            <td>01</td><td>73</td><td>IV</td><td>CE - CESANTIA</td><td>Agosto - 2026</td>
            <td><img onclick="detallePagoNomina('123','03644912291','202608','01');"></td>
          </tr>
        </table>
      </body></html>
    `;
    const parsedEmpty = parseDatosAfiliado(htmlEmptyPensionWithNomina);
    expect(parsedEmpty.firstIdSolicitud).toBe('04');
    expect(parsedEmpty.tipoPension).toBeNull();
    expect(parsedEmpty.latestIdPago).toBe('123');

    // Fragmento sin fila de encabezados -> respaldo por índice fijo (3 = Tipo de Pensión, 6 = Fecha de Solicitud)
    const htmlNoHeaders = `
      <html><body>
        <div id="solsPensionLabel">
          <table>
            <tr>
              <td>01</td><td>73</td><td>IV</td><td>VI</td><td></td><td></td><td>01/01/2024</td>
              <td><a onclick="detalleSolicitudesPension('01')">Ver</a></td>
            </tr>
            <tr>
              <td>02</td><td>73</td><td>IV</td><td>CE</td><td></td><td></td><td>15/09/2026</td>
              <td><a onclick="detalleSolicitudesPension('02')">Ver</a></td>
            </tr>
          </table>
        </div>
      </body></html>
    `;
    const parsedNoHeaders = parseDatosAfiliado(htmlNoHeaders);
    expect(parsedNoHeaders.firstIdSolicitud).toBe('02');
    expect(parsedNoHeaders.tipoPension).toBe('CE');

    const htmlNoValidDates = `
      <html><body>
        <div id="solsPensionLabel">
          <table>
            <tr>
              <th>Número de Solicitud</th><th>Col2</th><th>Col3</th><th>Tipo de<br>Pensión</th><th>Col5</th><th>Col6</th><th>Fecha de<br>Solicitud</th><th>Ver Detalle</th>
            </tr>
            <tr>
              <td>8</td><td></td><td></td><td>VI</td><td></td><td></td><td>N/A</td>
              <td></td>
            </tr>
            <tr>
              <td>15</td><td></td><td></td><td>   </td><td></td><td></td><td>31/04/2026</td>
              <td></td>
            </tr>
            <tr>
              <td>3</td><td></td><td></td><td>CE</td><td></td><td></td><td></td>
              <td></td>
            </tr>
          </table>
        </div>
      </body></html>
    `;
    const parsedFallback = parseDatosAfiliado(htmlNoValidDates);
    expect(parsedFallback.solicitudCount).toBe(3);
    expect(parsedFallback.firstIdSolicitud).toBe('15');
    expect(parsedFallback.tipoPension).toBeNull();
  });
});

describe('parseDatosSolicitante', () => {
  it('extracts fields from the real Datos del Solicitante text sample', () => {
    const sample = `
      Datos del Solicitante
      Apellido Paterno: SAENZ
      Apellido Materno: LOZANO
      Nombre(s): RAFAEL
      Sexo: MASCULINO
      UMF Control: 19
      Dirección ( Calle - Número Exterior - Número Interior ): AV. LAS PALMAS 123 INT 4
      Colonia: RESIDENCIAL LAS PALMAS
      Código Postal: 66634
      Delegación o Municipio: APODACA
      Entidad: NUEVO LEON
      Teléfono: (81) 21815927
      Correo electrónico: rafael.saenz@ejemplo.com
    `;

    const parsed = parseDatosSolicitante(sample);
    expect(parsed.apellidoPaterno).toBe('SAENZ');
    expect(parsed.apellidoMaterno).toBe('LOZANO');
    expect(parsed.nombre).toBe('RAFAEL');
    expect(parsed.sexo).toBe('MASCULINO');
    expect(parsed.umfControl).toBe('19');
    expect(parsed.direccion).toBe('AV. LAS PALMAS 123 INT 4');
    expect(parsed.colonia).toBe('RESIDENCIAL LAS PALMAS');
    expect(parsed.cp).toBe('66634');
    expect(parsed.municipio).toBe('APODACA');
    expect(parsed.entidad).toBe('NUEVO LEON');
    expect(parsed.telefono).toBe('(81) 21815927');
    expect(parsed.correo).toBe('rafael.saenz@ejemplo.com');

    expect(resolvePhoneOutcome(parsed.telefono, 1)).toEqual({
      telefono: '(81) 21815927',
      phoneStatus: PHONE_STATUS.CON_TELEFONO,
    });
  });

  it('applies phone status rules when teléfono is missing', () => {
    expect(resolvePhoneOutcome(null, 0)).toEqual({
      telefono: 'S/D',
      phoneStatus: PHONE_STATUS.SIN_TELEFONO_NI_URL,
    });
    expect(resolvePhoneOutcome('   ', 1)).toEqual({
      telefono: 'S/D',
      phoneStatus: PHONE_STATUS.SIN_TELEFONO_NI_URL,
    });
    expect(resolvePhoneOutcome(null, 2)).toEqual({
      telefono: null,
      phoneStatus: PHONE_STATUS.PENDIENTE_CON_URL,
    });
  });

  it('separates all tabular SISTRAP columns including entidad and telefono', () => {
    const tabularWithPhone =
      'Datos del Solicitante\n' +
      'Apellido Paterno:\tApellido Materno:\tNombre(s):\n' +
      'ELIZONDO\tVERA\tERNESTO\n' +
      'Sexo:\t \tUMF Control:\n' +
      'MASCULINO\t\t28 - UMF 28 Monterrey\n' +
      'Dirección ( Calle - Número Exterior - Número Interior ):\n' +
      'GABRIEL RUIZ 624\n' +
      'Colonia:\tCódigo Postal:\tDelegación o Municipio:\n' +
      'LOMAS DEL ROBLE\t66450\tSAN NICOLÁS DE LOS GARZA\n' +
      'Entidad:\t \tTeléfono:\n' +
      'NUEVO LEÓN\t \t(81) 80102534\n' +
      'Correo electrónico:';

    const parsed = parseDatosSolicitante(tabularWithPhone);
    expect(parsed.apellidoPaterno).toBe('ELIZONDO');
    expect(parsed.apellidoMaterno).toBe('VERA');
    expect(parsed.nombre).toBe('ERNESTO');
    expect(parsed.sexo).toBe('MASCULINO');
    expect(parsed.umfControl).toBe('28 - UMF 28 Monterrey');
    expect(parsed.direccion).toBe('GABRIEL RUIZ 624');
    expect(parsed.colonia).toBe('LOMAS DEL ROBLE');
    expect(parsed.cp).toBe('66450');
    expect(parsed.municipio).toBe('SAN NICOLÁS DE LOS GARZA');
    expect(parsed.entidad).toBe('NUEVO LEÓN');
    expect(parsed.telefono).toBe('(81) 80102534');
    expect(parsed.correo).toBeNull();

    const tabularWithNA =
      'Datos del Solicitante\n' +
      'Apellido Paterno:\tApellido Materno:\tNombre(s):\n' +
      'GARZA\tSOTELO\tDAGOBERTO\n' +
      'Sexo:\t \tUMF Control:\n' +
      'MASCULINO\t\tN/A\n' +
      'Dirección ( Calle - Número Exterior - Número Interior ):\n' +
      'PRIV. 16 DE SEPTIEMBRE 301 B\n' +
      'Colonia:\tCódigo Postal:\tDelegación o Municipio:\n' +
      'INDEPENDENCIA\t64720\tMONTERREY\n' +
      'Entidad:\t \tTeléfono:\n' +
      'NUEVO LEÓN\t \tN/A\n' +
      'Correo electrónico:';

    const parsedNA = parseDatosSolicitante(tabularWithNA);
    expect(parsedNA.apellidoPaterno).toBe('GARZA');
    expect(parsedNA.apellidoMaterno).toBe('SOTELO');
    expect(parsedNA.nombre).toBe('DAGOBERTO');
    expect(parsedNA.umfControl).toBeNull();
    expect(parsedNA.colonia).toBe('INDEPENDENCIA');
    expect(parsedNA.cp).toBe('64720');
    expect(parsedNA.municipio).toBe('MONTERREY');
    expect(parsedNA.entidad).toBe('NUEVO LEÓN');
    expect(parsedNA.telefono).toBeNull();
    expect(resolvePhoneOutcome(parsedNA.telefono, 1)).toEqual({
      telefono: 'S/D',
      phoneStatus: PHONE_STATUS.SIN_TELEFONO_NI_URL,
    });
  });
});

describe('parseDetalleConcepto', () => {
  it('computes liquidezEfectiva, percepcionesActuales and capacidadActualPct from real concept rows', () => {
    const sample = `
      Detalle Concepto
      Grupo Familiar\tConcepto\tComponente\tFecha Inicial\tFecha Final\tPorcentaje\tDias\tImporte
      01\t002 - AGUINALDO\t00\t01/11/2026\t30/11/2026\t100\t30\t$ 5,731.79
      01\t301 - PRESTAMO\t00\t01/11/2026\t30/11/2026\t0\t0\t-$ 536.68
      01\t013 - PAGO ORDINARIO\t00\t01/11/2026\t30/11/2026\t100\t30\t$ 5,731.79
      01\t007 - A. ASIST. 164-IV O V\t00\t01/11/2026\t30/11/2026\t15\t30\t$ 859.77
      TOTAL CONCEPTO GLOBAL $ 99,999.99
    `;

    const parsed = parseDetalleConcepto(sample);
    expect(parsed.liquidezEfectiva).toBe(12323.35);
    expect(parsed.percepcionesActuales).toBe(11786.67);
    expect(parsed.capacidadActualPct).toBe(85.48);
  });

  it('ignores positive rows outside 100%/15% and preserves negative capacidadActualPct', () => {
    const sample = `
      Grupo Familiar\tConcepto\tComponente\tFecha Inicial\tFecha Final\tPorcentaje\tDias\tImporte
      01\t013 - PAGO ORDINARIO\t00\t01/01/2027\t30/01/2027\t100\t30\t$ 10,000.00
      01\t015 - OTRO CONCEPTO\t01\t01/01/2027\t30/01/2027\t10\t30\t$ 1,000.00
      01\t007 - A. ASIST.\t00\t01/01/2027\t30/01/2027\t15\t30\t$ 1,500.00
      01\t301 - PRESTAMO\t00\t01/01/2027\t30/01/2027\t0\t0\t$ -4,000.00
      TOTAL CONCEPTO GLOBAL $ 8,500.00
    `;

    const parsed = parseDetalleConcepto(sample);
    expect(parsed.liquidezEfectiva).toBe(11500);
    expect(parsed.percepcionesActuales).toBe(7500);
    expect(parsed.capacidadActualPct).toBe(-15.94);
  });

  it('returns percepcionesActuales === liquidezEfectiva and 100% capacity when there are no negatives', () => {
    const sample = `
      Grupo Familiar\tConcepto\tComponente\tFecha Inicial\tFecha Final\tPorcentaje\tDias\tImporte
      01\t013 - PAGO ORDINARIO\t00\t01/01/2027\t30/01/2027\t100\t30\t$ 8,000.00
      01\t007 - A. ASIST.\t00\t01/01/2027\t30/01/2027\t15\t30\t$ 1,200.00
      TOTAL CONCEPTO GLOBAL $ 9,200.00
    `;

    const parsed = parseDetalleConcepto(sample);
    expect(parsed.liquidezEfectiva).toBe(9200);
    expect(parsed.percepcionesActuales).toBe(9200);
    expect(parsed.capacidadActualPct).toBe(100);
  });

  it('returns 0% capacity without NaN/Infinity when liquidezEfectiva is 0', () => {
    const sample = `
      Grupo Familiar\tConcepto\tComponente\tFecha Inicial\tFecha Final\tPorcentaje\tDias\tImporte
      01\t015 - OTRO\t00\t01/01/2027\t30/01/2027\t10\t30\t$ 500.00
      01\t301 - DESCUENTO\t00\t01/01/2027\t30/01/2027\t0\t0\t$ -536.68
      TOTAL CONCEPTO GLOBAL $ 0.00
    `;

    const parsed = parseDetalleConcepto(sample);
    expect(parsed.liquidezEfectiva).toBe(0);
    expect(parsed.percepcionesActuales).toBe(-536.68);
    expect(parsed.capacidadActualPct).toBe(0);
    expect(parsed.totalConceptoGlobal).toBe(0);
    expect(parsed.concepts).toHaveLength(2);
  });

  it('extracts structured concept rows and totalConceptoGlobal from space-separated text (Detalle Concepto.md) without truncating names', () => {
    const spaceSample = `
      Detalle Concepto

      Grupo Familiar  Concepto    Componente  Fecha Inicial   Fecha Final Porcentaje  Dias    Importe

      01  002 - AGUINALDO 00  01/11/2026  30/11/2026  100 30  $ 5,731.79

      01  301 - PRESTAMO  00  01/11/2026  30/11/2026  0   0   -$ 536.68

      01  013 - PAGO ORDINARIO    00  01/11/2026  30/11/2026  100 30  $ 5,731.79

      01  007 - A. ASIST. 164-IV O V  00  01/11/2026  30/11/2026  15  30  $ 859.77

      TOTAL CONCEPTO GLOBAL $ 11,786.67
    `;

    const parsed = parseDetalleConcepto(spaceSample);
    expect(parsed.totalConceptoGlobal).toBe(11786.67);
    expect(parsed.concepts).toHaveLength(4);
    expect(parsed.concepts).toEqual([
      {
        grupoFamiliar: '01',
        concepto: '002 - AGUINALDO',
        componente: '00',
        fechaInicial: '01/11/2026',
        fechaFinal: '30/11/2026',
        porcentaje: 100,
        dias: 30,
        importe: 5731.79,
      },
      {
        grupoFamiliar: '01',
        concepto: '301 - PRESTAMO',
        componente: '00',
        fechaInicial: '01/11/2026',
        fechaFinal: '30/11/2026',
        porcentaje: 0,
        dias: 0,
        importe: -536.68,
      },
      {
        grupoFamiliar: '01',
        concepto: '013 - PAGO ORDINARIO',
        componente: '00',
        fechaInicial: '01/11/2026',
        fechaFinal: '30/11/2026',
        porcentaje: 100,
        dias: 30,
        importe: 5731.79,
      },
      {
        grupoFamiliar: '01',
        concepto: '007 - A. ASIST. 164-IV O V',
        componente: '00',
        fechaInicial: '01/11/2026',
        fechaFinal: '30/11/2026',
        porcentaje: 15,
        dias: 30,
        importe: 859.77,
      },
    ]);
  });

  it('extracts structured concept rows and totalConceptoGlobal from SISTRAP HTML table', () => {
    const htmlSample = `
      <html><body>
        <table>
          <tr>
            <th>Grupo Familiar</th><th>Concepto</th><th>Componente</th>
            <th>Fecha Inicial</th><th>Fecha Final</th><th>Porcentaje</th><th>Dias</th><th>Importe</th>
          </tr>
          <tr>
            <td>01</td><td>002 - AGUINALDO</td><td>00</td>
            <td>01/11/2026</td><td>30/11/2026</td><td>100</td><td>30</td><td>$ 5,731.79</td>
          </tr>
          <tr>
            <td>01</td><td>301 - PRESTAMO</td><td>00</td>
            <td>01/11/2026</td><td>30/11/2026</td><td>0</td><td>0</td><td>$ -536.68</td>
          </tr>
          <tr>
            <td colspan="7">TOTAL CONCEPTO GLOBAL</td>
            <td>$ 5,195.11</td>
          </tr>
        </table>
      </body></html>
    `;

    const parsed = parseDetalleConcepto(htmlSample);
    expect(parsed.totalConceptoGlobal).toBe(5195.11);
    expect(parsed.concepts).toHaveLength(2);
    expect(parsed.concepts[0].grupoFamiliar).toBe('01');
    expect(parsed.concepts[0].componente).toBe('00');
    expect(parsed.concepts[1].importe).toBe(-536.68);
  });
});
