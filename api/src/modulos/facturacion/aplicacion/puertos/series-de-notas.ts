import type { TipoDeNota } from '../../dominio/index.js';

/**
 * Series de numeración de las notas de la empresa de la transacción (HU-06.03): una por tipo (NC, ND). La DIAN no
 * autoriza rangos para las notas; el software las numera sin huecos ni repetidos.
 */
export interface SeriesDeNotas {
  /**
   * Toma el siguiente consecutivo de la serie. Queda bloqueada hasta el final de la transacción: si la nota no se
   * guarda, el número vuelve.
   */
  reservar(tipo: TipoDeNota): Promise<number>;
}
