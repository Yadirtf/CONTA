import { saldoDelRango } from '../../../../src/modulos/facturacion/dominio/index.js';

// HU-06.07: cuándo una resolución se está acabando o vence.

const HOY = '2026-12-05';
const rango = (desde: number, hasta: number, siguiente: number, vigenteHasta = '2027-12-31') => ({ desde, hasta, siguiente, vigenteHasta });

describe('saldoDelRango', () => {
  it('con el 10 % justo todavía está al día; con menos, se está acabando', () => {
    expect(saldoDelRango(rango(1, 1000, 901), HOY)).toMatchObject({ disponibles: 100, total: 1000, niveles: [] });
    expect(saldoDelRango(rango(1, 1000, 902), HOY)).toMatchObject({ disponibles: 99, niveles: ['por-agotarse'] });
  });

  it('en un rango pequeño avisa cuando quedan menos de 20 números aunque sean más del 10 %', () => {
    expect(saldoDelRango(rango(1, 50, 31), HOY).niveles).toEqual([]);
    expect(saldoDelRango(rango(1, 50, 32), HOY)).toMatchObject({ disponibles: 19, niveles: ['por-agotarse'] });
  });

  it('sin números está agotada, no «por agotarse»', () => {
    expect(saldoDelRango(rango(1, 100, 101), HOY)).toMatchObject({ disponibles: 0, niveles: ['agotada'] });
  });

  it('avisa 30 días antes del fin de la vigencia y dice vencida al día siguiente del último', () => {
    expect(saldoDelRango(rango(1, 1000, 1, '2027-01-05'), HOY).niveles).toEqual([]);
    expect(saldoDelRango(rango(1, 1000, 1, '2027-01-04'), HOY)).toMatchObject({ diasDeVigencia: 30, niveles: ['por-vencer'] });
    expect(saldoDelRango(rango(1, 1000, 1, HOY), HOY)).toMatchObject({ diasDeVigencia: 0, niveles: ['por-vencer'] });
    expect(saldoDelRango(rango(1, 1000, 1, '2026-12-04'), HOY)).toMatchObject({ diasDeVigencia: -1, niveles: ['vencida'] });
  });

  it('junta lo que le pase, del más grave al menos grave', () => {
    expect(saldoDelRango(rango(1, 1000, 995, '2026-12-20'), HOY).niveles).toEqual(['por-agotarse', 'por-vencer']);
    expect(saldoDelRango(rango(1, 10, 11, '2026-01-01'), HOY).niveles).toEqual(['vencida', 'agotada']);
  });

  it('no pierde exactitud en rangos enormes (hasta 2^53 − 1)', () => {
    const hasta = Number.MAX_SAFE_INTEGER;
    const total = hasta; // desde 1
    const diezPorCiento = BigInt(total) / 10n;
    const justo = saldoDelRango(rango(1, hasta, hasta - Number(diezPorCiento) + 1), HOY);
    expect(justo.disponibles).toBe(Number(diezPorCiento));
    expect(justo.niveles).toEqual(['por-agotarse']); // 900719925474099 × 10 < 9007199254740991
    expect(saldoDelRango(rango(1, hasta, hasta - Number(diezPorCiento)), HOY).niveles).toEqual([]);
  });
});
