import { ErrorDominio } from '../../../../src/compartido/dominio/index.js';
import {
  numeroProvisional,
  revisarHoraDeclarada,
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
  ])('rechaza %s', (_caso, datos) => {
    expect(codigoDe(() => ventaSinConexion(datos))).toBe('venta.sin-conexion-invalida');
  });

  it('acepta una hora del pasado reciente y un reloj adelantado hasta 5 minutos', () => {
    const ahora = new Date('2026-12-03T16:00:00Z');
    expect(codigoDe(() => revisarHoraDeclarada(ventaSinConexion(valida), ahora))).toBe('ninguno');
    const adelantada = ventaSinConexion({ ...valida, vendidaEn: '2026-12-03T16:04:59.000Z' });
    expect(codigoDe(() => revisarHoraDeclarada(adelantada, ahora))).toBe('ninguno');
  });

  it('rechaza una hora del futuro y una venta de hace más de 30 días', () => {
    const ahora = new Date('2026-12-03T16:00:00Z');
    const futura = ventaSinConexion({ ...valida, vendidaEn: '2026-12-03T16:05:01.000Z' });
    expect(codigoDe(() => revisarHoraDeclarada(futura, ahora))).toBe('venta.hora-del-celular');
    const vieja = ventaSinConexion({ ...valida, vendidaEn: '2026-11-03T15:59:59.000Z' });
    expect(codigoDe(() => revisarHoraDeclarada(vieja, ahora))).toBe('venta.sin-conexion-vencida');
  });

  it('arma el número provisional con cuatro cifras como mínimo', () => {
    expect(numeroProvisional({ dispositivo: 'A1B2C3D4', secuencia: 7 })).toBe('P-A1B2C3D4-0007');
    expect(numeroProvisional({ dispositivo: 'A1B2C3D4', secuencia: 123456 })).toBe('P-A1B2C3D4-123456');
  });
});
