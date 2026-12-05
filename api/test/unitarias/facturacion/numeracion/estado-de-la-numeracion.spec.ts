import { estadoDeLaNumeracion, ResolucionDeNumeracion } from '../../../../src/modulos/facturacion/dominio/index.js';

// HU-06.07: el estado de cada clase para el dueño y el contador, eligiendo la resolución como la elige la venta.

const HOY = '2026-12-05';

interface Datos {
  desde?: number;
  hasta?: number;
  siguiente?: number;
  vigenteDesde?: string;
  vigenteHasta?: string;
  clase?: 'factura' | 'pos';
  prefijo?: string;
}

function guardada(id: string, d: Datos = {}) {
  const { desde = 1, hasta = 1000, siguiente = 1, vigenteDesde = '2026-01-01', vigenteHasta = '2027-12-31', clase = 'factura', prefijo = 'SETP' } = d;
  return { id, siguiente, resolucion: ResolucionDeNumeracion.crear({ numero: '18760000001', prefijo, desde, hasta, vigenteDesde, vigenteHasta, clase }) };
}

describe('estadoDeLaNumeracion', () => {
  it('sin resoluciones no hay nada que mostrar', () => {
    expect(estadoDeLaNumeracion([], HOY)).toEqual([]);
  });

  it('una resolución al día no pide nada', () => {
    const [factura] = estadoDeLaNumeracion([guardada('a', { siguiente: 10 })], HOY);
    expect(factura).toMatchObject({ clase: 'factura', resolucionId: 'a', disponibles: 991, total: 1000, enUso: true, niveles: [], atender: false });
  });

  it('se está acabando y no hay otra: el dueño tiene que atender', () => {
    const [factura] = estadoDeLaNumeracion([guardada('a', { siguiente: 950 })], HOY);
    expect(factura).toMatchObject({ disponibles: 51, niveles: ['por-agotarse'], conRelevo: false, atender: true });
  });

  it('si ya cargó la siguiente resolución, lo muestra sin pedir nada', () => {
    const estado = estadoDeLaNumeracion([guardada('a', { siguiente: 950 }), guardada('b', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteDesde: '2026-01-01' })], HOY);
    // La venta toma la de vigencia más reciente y, si empatan, la última cargada: b.
    expect(estado[0]).toMatchObject({ resolucionId: 'b', niveles: [], conRelevo: true, atender: false });
  });

  it('cuando la vieja sigue en uso y la nueva espera, la vieja muestra el aviso con relevo', () => {
    const vieja = guardada('a', { siguiente: 995, vigenteDesde: '2026-06-01' });
    const nueva = guardada('b', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteDesde: '2026-01-01' });
    expect(estadoDeLaNumeracion([vieja, nueva], HOY)[0]).toMatchObject({ resolucionId: 'a', niveles: ['por-agotarse'], conRelevo: true, atender: false });
  });

  it('agotada y sin otra: no se puede facturar hoy', () => {
    const [factura] = estadoDeLaNumeracion([guardada('a', { siguiente: 1001 })], HOY);
    expect(factura).toMatchObject({ enUso: false, niveles: ['agotada'], atender: true });
  });

  it('si la siguiente empieza más adelante, hoy no se puede facturar y se muestra cuándo empieza', () => {
    const futura = guardada('b', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteDesde: '2027-01-01', vigenteHasta: '2027-06-30' });
    const estado = estadoDeLaNumeracion([guardada('a', { siguiente: 1001 }), futura], HOY)[0];
    expect(estado).toMatchObject({ resolucionId: 'b', vigenteDesde: '2027-01-01', enUso: false, niveles: [], atender: true });
  });

  it('una que empieza más adelante, cargada antes de tiempo, es relevo de la que está en uso', () => {
    const futura = guardada('b', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteDesde: '2027-01-01' });
    expect(estadoDeLaNumeracion([guardada('a', { siguiente: 990 }), futura], HOY)[0]).toMatchObject({ resolucionId: 'a', conRelevo: true, atender: false });
  });

  it('B1: una que empieza en más de 30 días no es relevo; dentro de 30 días sí', () => {
    const lejana = guardada('b', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteDesde: '2099-01-01', vigenteHasta: '2099-12-31' });
    expect(estadoDeLaNumeracion([guardada('a', { siguiente: 990 }), lejana], HOY)[0]).toMatchObject({ resolucionId: 'a', conRelevo: false, atender: true });
    const cercana = guardada('c', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteDesde: '2027-01-04' });
    expect(estadoDeLaNumeracion([guardada('a', { siguiente: 990 }), cercana], HOY)[0]).toMatchObject({ conRelevo: true, atender: false });
  });

  it('una vencida no cuenta como relevo', () => {
    const vencida = guardada('b', { desde: 1001, hasta: 2000, siguiente: 1001, vigenteHasta: '2026-11-30' });
    expect(estadoDeLaNumeracion([guardada('a', { siguiente: 950 }), vencida], HOY)[0]).toMatchObject({ resolucionId: 'a', conRelevo: false, atender: true });
  });

  it('cada clase va por su lado, factura antes que POS', () => {
    const estado = estadoDeLaNumeracion([guardada('p', { clase: 'pos', prefijo: 'POS', siguiente: 999 }), guardada('f')], HOY);
    expect(estado.map((e) => [e.clase, e.atender])).toEqual([
      ['factura', false],
      ['pos', true],
    ]);
  });
});
