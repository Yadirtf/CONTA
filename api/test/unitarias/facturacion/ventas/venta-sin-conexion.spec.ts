import { ErrorDominio } from '../../../../src/compartido/dominio/index.js';
import {
  conHoraRevisada,
  MAXIMO_DE_NUMEROS_A_MOSTRAR,
  numeroProvisional,
  resumenDeLaSerie,
  ventaSinConexion,
} from '../../../../src/modulos/facturacion/dominio/index.js';

// HU-06.05 (ADR-0020): reglas de lo que dice el celular de una venta hecha sin internet.

const codigoDe = (accion: () => unknown): string => {
  try {
    accion();
  } catch (e) {
    return e instanceof ErrorDominio ? e.codigo : String(e);
  }
  return 'ninguno';
};

const valida = { dispositivo: 'A1B2C3D4', secuencia: 7, vendidaEn: '2026-12-03T15:04:05.000Z' };

describe('venta sin conexión (HU-06.05)', () => {
  it('lee el dispositivo, la secuencia y la hora declarada', () => {
    expect(ventaSinConexion(valida)).toEqual({ dispositivo: 'A1B2C3D4', secuencia: 7, vendidaEn: new Date(valida.vendidaEn) });
  });

  it.each([
    ['dispositivo en minúsculas', { ...valida, dispositivo: 'a1b2c3d4' }],
    ['dispositivo corto', { ...valida, dispositivo: 'A1B2' }],
    ['dispositivo con inyección', { ...valida, dispositivo: "A1B2C3D'" }],
    ['secuencia cero', { ...valida, secuencia: 0 }],
    ['secuencia decimal', { ...valida, secuencia: 1.5 }],
    ['secuencia en texto', { ...valida, secuencia: '7' }],
    ['secuencia enorme', { ...valida, secuencia: 1_000_000 }],
    ['hora sin zona', { ...valida, vendidaEn: '2026-12-03T15:04:05' }],
    ['hora imposible', { ...valida, vendidaEn: '2026-13-45T99:04:05Z' }],
    ['hora como número', { ...valida, vendidaEn: 1764774245000 }],
    // B1: una fecha imposible no se corre al día siguiente: se rechaza.
    ['31 de noviembre', { ...valida, vendidaEn: '2026-11-31T10:00:00Z' }],
    ['30 de febrero', { ...valida, vendidaEn: '2026-02-30T10:00:00Z' }],
    ['24:00', { ...valida, vendidaEn: '2026-12-02T24:00:00Z' }],
    ['segundo 60', { ...valida, vendidaEn: '2026-12-02T23:59:60Z' }],
  ])('rechaza %s', (_caso, datos) => {
    expect(codigoDe(() => ventaSinConexion(datos))).toBe('venta.sin-conexion-invalida');
  });

  it('conserva una hora del pasado reciente y un reloj adelantado hasta 5 minutos', () => {
    const ahora = new Date('2026-12-03T16:00:00Z');
    expect(conHoraRevisada(ventaSinConexion(valida), ahora).vendidaEn).toEqual(new Date(valida.vendidaEn));
    const adelantada = ventaSinConexion({ ...valida, vendidaEn: '2026-12-03T16:04:59.000Z' });
    expect(conHoraRevisada(adelantada, ahora).vendidaEn).toEqual(new Date('2026-12-03T16:04:59.000Z'));
  });

  it('M2: una hora del futuro o de hace más de 30 días queda como dudosa (null), sin rechazar la venta', () => {
    const ahora = new Date('2026-12-03T16:00:00Z');
    for (const hora of ['2026-12-03T16:05:01.000Z', '2026-11-03T15:59:59.000Z', '1970-01-01T00:00:00.000Z']) {
      const revisada = conHoraRevisada(ventaSinConexion({ ...valida, vendidaEn: hora }), ahora);
      expect(revisada).toEqual({ dispositivo: 'A1B2C3D4', secuencia: 7, vendidaEn: null });
    }
  });

  it('arma el número provisional con cuatro cifras como mínimo', () => {
    expect(numeroProvisional({ dispositivo: 'A1B2C3D4', secuencia: 7 })).toBe('P-A1B2C3D4-0007');
    expect(numeroProvisional({ dispositivo: 'A1B2C3D4', secuencia: 123456 })).toBe('P-A1B2C3D4-123456');
  });
});

describe('serie provisional de un celular (HU-06.05, trazabilidad)', () => {
  it('sin saltos no falta nada', () => {
    expect(resumenDeLaSerie([1, 2, 3])).toEqual({ recibidas: 3, ultima: 3, faltan: [], totalQueFalta: 0, fueraDeOrden: [] });
  });

  it('muestra los números que no han llegado, en orden', () => {
    expect(resumenDeLaSerie([1, 2, 4, 7])).toEqual({ recibidas: 4, ultima: 7, faltan: [3, 5, 6], totalQueFalta: 3, fueraDeOrden: [] });
  });

  it('M1: marca los números que llegaron después de uno mayor (una venta atascada o puesta para tapar un salto)', () => {
    expect(resumenDeLaSerie([1, 2, 4, 3])).toEqual({ recibidas: 4, ultima: 4, faltan: [], totalQueFalta: 0, fueraDeOrden: [3] });
    expect(resumenDeLaSerie([7, 1, 2, 4]).fueraDeOrden).toEqual([1, 2, 4]);
  });

  it('muestra como mucho 50 faltantes pero cuenta todos', () => {
    const resumen = resumenDeLaSerie([1000]);
    expect(resumen.faltan).toHaveLength(MAXIMO_DE_NUMEROS_A_MOSTRAR);
    expect(resumen.faltan[0]).toBe(1);
    expect(resumen.totalQueFalta).toBe(999);
  });

  it('un celular sin ventas recibidas no tiene serie', () => {
    expect(resumenDeLaSerie([])).toEqual({ recibidas: 0, ultima: 0, faltan: [], totalQueFalta: 0, fueraDeOrden: [] });
  });
});
