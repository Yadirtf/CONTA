import type { IdEmpresa } from '../../../../compartido/dominio/index.js';
import type { ColaDeEmisiones } from './cola-de-emisiones.js';

/**
 * Bandeja de las notas a las que les falta firmar y encolar su documento (HU-06.03). Funciona igual que la de las
 * ventas: se encola junto con la nota y se completa al dejar el documento en la cola de la DIAN. El id es el de la nota.
 */
export type ColaDeEmisionDeNotas = ColaDeEmisiones;

export interface NotaPendiente {
  readonly empresaId: IdEmpresa;
  readonly notaId: string;
}

/** Toma, de todas las empresas, las notas vencidas y las reserva un rato. */
export interface FuenteDeNotasPendientes {
  tomarVencidas(ahora: Date, limite: number): Promise<NotaPendiente[]>;
}

export const FUENTE_DE_NOTAS_PENDIENTES = Symbol('FuenteDeNotasPendientes');
