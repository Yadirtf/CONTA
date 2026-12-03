import type { ColaDeEmisionDeNotas } from './cola-de-emision-de-notas.js';
import type { RepositorioDeNotas } from './repositorio-de-notas.js';
import type { RepositorioDeVentas } from './repositorio-de-ventas.js';
import type { SeriesDeNotas } from './series-de-notas.js';

/** Lo que una transacción de notas puede tocar: las notas, sus series y su bandeja, y la venta que corrigen (solo leer). */
export interface RepositoriosDeNota {
  readonly notas: RepositorioDeNotas;
  readonly series: SeriesDeNotas;
  readonly emisiones: ColaDeEmisionDeNotas;
  readonly ventas: Pick<RepositorioDeVentas, 'conId' | 'facturaDe'>;
}
