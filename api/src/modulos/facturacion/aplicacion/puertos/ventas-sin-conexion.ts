import type { VentaSinConexion } from '../../dominio/index.js';

/**
 * HU-06.05: el número provisional de las ventas que un celular hizo sin internet, en la empresa de la transacción
 * (RLS). Solo lee e inserta: lo que dijo el celular no se edita ni se borra.
 */
export interface VentasSinConexion {
  /** Enlaza la venta con su número provisional. false, sin guardar, si ese número ya es de otra venta. */
  registrar(ventaId: string, venta: VentaSinConexion): Promise<boolean>;
  /** «P-A1B2C3D4-0007», o null si la venta se hizo con señal. */
  provisionalDe(ventaId: string): Promise<string | null>;
  /** Las secuencias recibidas de cada celular, para ver los saltos de su serie. */
  series(): Promise<SerieDeUnCelular[]>;
  /** Las últimas ventas hechas sin internet, la que llegó más tarde primero. */
  recientes(limite: number): Promise<VentaSinConexionRecibida[]>;
}

export interface SerieDeUnCelular {
  readonly dispositivo: string;
  readonly secuencias: readonly number[];
  readonly ultimaLlegada: Date;
}

/** Recibo provisional → factura, con las dos horas: cuándo se cobró (según el celular) y cuándo llegó. */
export interface VentaSinConexionRecibida {
  readonly ventaId: string;
  readonly provisional: string;
  readonly numero: string;
  readonly total: string;
  readonly vendidaEn: Date;
  readonly recibidaEn: Date;
}
