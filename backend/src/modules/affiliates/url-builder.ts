export type CaptureStep = 'afiliado' | 'solicitante' | 'concepto';

export interface AffiliateLinkSource {
  nss: string;
  curp: string | null;
  solicitudCount: number;
  firstIdSolicitud: string | null;
  latestIdPago: string | null;
  latestIdPeriodo: string | null;
  latestIdGrupoFamiliar: string | null;
}

export interface AffiliateStepLinks {
  linkNss: string | null;
  linkCurp: string | null;
}

const SISTRAP_BASE = 'http://sistrap.imss.gob.mx/spes';

export function buildAffiliateLinks(
  affiliate: AffiliateLinkSource,
  step: CaptureStep
): AffiliateStepLinks {
  const cleanedNss = affiliate.nss.replace(/[\s\-/]/g, '');
  const nss11 =
    cleanedNss.length > 0 && cleanedNss.length < 11
      ? cleanedNss.padStart(11, '0')
      : cleanedNss;
  const nss10 = nss11.slice(0, 10);
  const verificador = nss11.slice(10, 11);
  const curp = affiliate.curp?.trim() ?? '';

  if (step === 'afiliado') {
    const linkNss =
      `${SISTRAP_BASE}/cgcu0054.do?do=consultaPago&radio=nss` +
      `&indPagoEspecial=0&indLaudo=0&indIndemGlobal=0&indNomina=1&indPago=0` +
      `&indPensionesAsociadas=0&indSolicitudesPension=1&indPrestamosIMSS=0` +
      `&indPrestamosFinancieros=1&nss=${encodeURIComponent(nss10)}` +
      `&verificador=${encodeURIComponent(verificador)}&curp=` +
      `&indGastosFunerarios=0&botonBack=Regresar`;

    const linkCurp = curp
      ? `${SISTRAP_BASE}/cgcu0054.do?do=consultaPago&radio=curp&verificador=` +
        `&curp=${encodeURIComponent(curp)}&indSolicitudesPension=1` +
        `&indNomina=1&indPrestamosFinancieros=1`
      : null;

    return { linkNss, linkCurp };
  }

  if (step === 'solicitante') {
    const idSolicitud = affiliate.firstIdSolicitud?.trim() ?? '';
    if (affiliate.solicitudCount <= 0 || !idSolicitud) {
      return { linkNss: null, linkCurp: null };
    }

    const encIdSol = encodeURIComponent(idSolicitud);
    const encNss10 = encodeURIComponent(nss10);
    const encVerif = encodeURIComponent(verificador);

    const linkNss =
      `${SISTRAP_BASE}/ts_tscu0014_1.do?idSolicitud=${encIdSol}` +
      `&nss=${encNss10}&verificador=${encVerif}` +
      `&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago` +
      `&parmsht=0,0,0,0,1,1,0,1,nss,${encNss10},${encVerif},%20,`;

    const linkCurp = curp
      ? `${SISTRAP_BASE}/ts_tscu0014_1.do?idSolicitud=${encIdSol}` +
        `&nss=${encNss10}&verificador=${encVerif}` +
        `&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago` +
        `&parmsht=0,0,0,0,1,1,0,1,curp,${encNss10},${encVerif},${encodeURIComponent(curp)},`
      : null;

    return { linkNss, linkCurp };
  }

  // step === 'concepto'
  const idPago = affiliate.latestIdPago?.trim() ?? '';
  const idPeriodo = affiliate.latestIdPeriodo?.trim() ?? '';
  const idGrupoFamiliar = affiliate.latestIdGrupoFamiliar?.trim() ?? '';

  if (!idPago || !idPeriodo || !idGrupoFamiliar) {
    return { linkNss: null, linkCurp: null };
  }

  const encNss11 = encodeURIComponent(nss11);
  const encNss10 = encodeURIComponent(nss10);
  const encVerif = encodeURIComponent(verificador);
  const encIdPago = encodeURIComponent(idPago);
  const encIdPeriodo = encodeURIComponent(idPeriodo);
  const encIdGrupo = encodeURIComponent(idGrupoFamiliar);

  const linkNss =
    `${SISTRAP_BASE}/cgcu0059.do?do=consultarConceptoNomina` +
    `&nss=${encNss11}&idPago=${encIdPago}&historicoTramite=true&radio=nss` +
    `&indPagoEspecial=&indLaudo=&indIndemGlobal=` +
    `&idPeriodo=${encIdPeriodo}&idGrupoFamiliar=${encIdGrupo}&indPago=0` +
    `&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago` +
    `&parmsht=0,0,0,0,1,1,0,1,0,nss,${encNss10},${encVerif},%20,`;

  const linkCurp = curp
    ? `${SISTRAP_BASE}/cgcu0059.do?do=consultarConceptoNomina` +
      `&nss=${encNss11}&idPago=${encIdPago}&historicoTramite=true&radio=curp` +
      `&indPagoEspecial=&indLaudo=&indIndemGlobal=` +
      `&idPeriodo=${encIdPeriodo}&idGrupoFamiliar=${encIdGrupo}&indPago=0` +
      `&urlRetornoCGCU0054=cgcu0054.do?do=consultaPago` +
      `&parmsht=0,0,0,0,1,1,0,1,0,curp,${encNss10},${encVerif},${encodeURIComponent(curp)},`
    : null;

  return { linkNss, linkCurp };
}
