import { describe, expect, it } from 'vitest';
import { parseDatosAfiliado } from './parsers/datos-afiliado.parser';
import { buildAffiliateLinks } from './url-builder';

describe('buildAffiliateLinks', () => {
  it('matches real example 1 (CAEF620517MCHZLL08)', () => {
    const source = {
      nss: '33816283635',
      curp: 'CAEF620517MCHZLL08',
      solicitudCount: 1,
      firstIdSolicitud: '01',
      latestIdPago: '812827118',
      latestIdPeriodo: '202701',
      latestIdGrupoFamiliar: '01',
    };

    expect(buildAffiliateLinks(source, 'afiliado').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/cgcu0054.do?do=consultaPago&radio=curp&verificador=&curp=CAEF620517MCHZLL08&indSolicitudesPension=1&indNomina=1&indPrestamosFinancieros=1'
    );
    expect(buildAffiliateLinks(source, 'solicitante').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/ts_tscu0014_1.do?idSolicitud=01&nss=3381628363&verificador=5&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,curp,3381628363,5,CAEF620517MCHZLL08,'
    );
    expect(buildAffiliateLinks(source, 'concepto').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/cgcu0059.do?do=consultarConceptoNomina&nss=33816283635&idPago=812827118&historicoTramite=true&radio=curp&indPagoEspecial=&indLaudo=&indIndemGlobal=&idPeriodo=202701&idGrupoFamiliar=01&indPago=0&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,0,curp,3381628363,5,CAEF620517MCHZLL08,'
    );
  });

  it('matches real example 2 (EIVE580513HNLLRR00)', () => {
    const source = {
      nss: '43765827688',
      curp: 'EIVE580513HNLLRR00',
      solicitudCount: 1,
      firstIdSolicitud: '01',
      latestIdPago: '813256674',
      latestIdPeriodo: '202701',
      latestIdGrupoFamiliar: '01',
    };

    expect(buildAffiliateLinks(source, 'afiliado').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/cgcu0054.do?do=consultaPago&radio=curp&verificador=&curp=EIVE580513HNLLRR00&indSolicitudesPension=1&indNomina=1&indPrestamosFinancieros=1'
    );
    expect(buildAffiliateLinks(source, 'solicitante').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/ts_tscu0014_1.do?idSolicitud=01&nss=4376582768&verificador=8&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,curp,4376582768,8,EIVE580513HNLLRR00,'
    );
    expect(buildAffiliateLinks(source, 'concepto').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/cgcu0059.do?do=consultarConceptoNomina&nss=43765827688&idPago=813256674&historicoTramite=true&radio=curp&indPagoEspecial=&indLaudo=&indIndemGlobal=&idPeriodo=202701&idGrupoFamiliar=01&indPago=0&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,0,curp,4376582768,8,EIVE580513HNLLRR00,'
    );
  });

  it('matches real example 3 (GASD561201HTSRTG04) and linkNss format', () => {
    const source = {
      nss: '43735601981',
      curp: 'GASD561201HTSRTG04',
      solicitudCount: 1,
      firstIdSolicitud: '01',
      latestIdPago: '813215938',
      latestIdPeriodo: '202701',
      latestIdGrupoFamiliar: '01',
    };

    expect(buildAffiliateLinks(source, 'solicitante').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/ts_tscu0014_1.do?idSolicitud=01&nss=4373560198&verificador=1&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,curp,4373560198,1,GASD561201HTSRTG04,'
    );
    expect(buildAffiliateLinks(source, 'solicitante').linkNss).toBe(
      'http://sistrap.imss.gob.mx/spes/ts_tscu0014_1.do?idSolicitud=01&nss=4373560198&verificador=1&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,nss,4373560198,1,%20,'
    );
    expect(buildAffiliateLinks(source, 'concepto').linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/cgcu0059.do?do=consultarConceptoNomina&nss=43735601981&idPago=813215938&historicoTramite=true&radio=curp&indPagoEspecial=&indLaudo=&indIndemGlobal=&idPeriodo=202701&idGrupoFamiliar=01&indPago=0&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,0,curp,4373560198,1,GASD561201HTSRTG04,'
    );
    expect(buildAffiliateLinks(source, 'concepto').linkNss).toBe(
      'http://sistrap.imss.gob.mx/spes/cgcu0059.do?do=consultarConceptoNomina&nss=43735601981&idPago=813215938&historicoTramite=true&radio=nss&indPagoEspecial=&indLaudo=&indIndemGlobal=&idPeriodo=202701&idGrupoFamiliar=01&indPago=0&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,0,nss,4373560198,1,%20,'
    );
  });

  it('returns null links when required solicitante or concepto fields are missing', () => {
    const emptySource = {
      nss: '43735601981',
      curp: 'GASD561201HTSRTG04',
      solicitudCount: 0,
      firstIdSolicitud: null,
      latestIdPago: null,
      latestIdPeriodo: null,
      latestIdGrupoFamiliar: null,
    };

    expect(buildAffiliateLinks(emptySource, 'solicitante')).toEqual({
      linkNss: null,
      linkCurp: null,
    });
    expect(buildAffiliateLinks(emptySource, 'concepto')).toEqual({
      linkNss: null,
      linkCurp: null,
    });
  });

  it('builds solicitante URL with the most recent idSolicitud selected from div#solsPensionLabel', () => {
    const html = `
      <html><body>
        <input type="hidden" name="nss" value="4376582768">
        <input type="hidden" name="verificador" value="8">
        <div id="solsPensionLabel">
          <table>
            <tr>
              <th>Número de Solicitud</th><th>Tipo</th><th>Subtipo</th><th>Estado</th><th>Del</th><th>Subdel</th><th>Fecha de Solicitud</th><th>Ver Detalle</th>
            </tr>
            <tr>
              <td>01</td><td>CE</td><td></td><td></td><td>20</td><td>08</td><td>12/05/2023</td>
              <td><a onclick="detalleSolicitudesPension('01')">Ver</a></td>
            </tr>
            <tr>
              <td>07</td><td>CE</td><td></td><td></td><td>20</td><td>08</td><td>20/11/2026</td>
              <td><a onclick="detalleSolicitudesPension('07')">Ver</a></td>
            </tr>
            <tr>
              <td>03</td><td>CE</td><td></td><td></td><td>20</td><td>08</td><td>05/08/2025</td>
              <td><a onclick="detalleSolicitudesPension('03')">Ver</a></td>
            </tr>
          </table>
        </div>
      </body></html>
    `;

    const parsed = parseDatosAfiliado(html);
    expect(parsed.firstIdSolicitud).toBe('07');

    const links = buildAffiliateLinks(
      {
        nss: parsed.nss!,
        curp: 'EIVE580513HNLLRR00',
        solicitudCount: parsed.solicitudCount,
        firstIdSolicitud: parsed.firstIdSolicitud,
        latestIdPago: null,
        latestIdPeriodo: null,
        latestIdGrupoFamiliar: null,
      },
      'solicitante'
    );

    expect(links.linkNss).toBe(
      'http://sistrap.imss.gob.mx/spes/ts_tscu0014_1.do?idSolicitud=07&nss=4376582768&verificador=8&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,nss,4376582768,8,%20,'
    );
    expect(links.linkCurp).toBe(
      'http://sistrap.imss.gob.mx/spes/ts_tscu0014_1.do?idSolicitud=07&nss=4376582768&verificador=8&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago&parmsht=0,0,0,0,1,1,0,1,curp,4376582768,8,EIVE580513HNLLRR00,'
    );
  });
});
