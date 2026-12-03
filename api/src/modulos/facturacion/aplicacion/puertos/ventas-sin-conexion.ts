import type { VentaSinConexion } from '../../dominio/index.js';

/**
 * HU-06.05: el número provisional de las ventas que una persona hizo sin internet en un celular, en la empresa de la
 * transacción (RLS). Solo lee e inserta: lo que dijo el celular no se edita ni se borra. La persona de cada serie la
 * pone la base desde la venta (quien la registró), nunca la petición.
 */
export interface VentasSinConexion {
  /** Enlaza la venta con su número provisional. false, sin guardar, si ese número ya es de otra venta de la serie. */
  registrar(ventaId: string, venta: VentaSinConexion): Promise<boolean>;
  /** «P-A1B2C3D4-0007», o null si la venta se hizo con señal. */
  provisionalDe(ventaId: string): Promise<string | null>;
  /** Las series con llegadas más recientes (como mucho `limite`), cada una con sus secuencias en orden de llegada. */
  series(limite: number): Promise<SerieDeUnCelular[]>;
  /** Las últimas ventas hechas sin internet, la que llegó más tarde primero. */
  recientes(limite: number): Promise<VentaSinConexionRecibida[]>;
}

/** La serie de una persona en un celular. */
export interface SerieDeUnCelular {
  readonly usuarioId: string;
  readonly dispositivo: string;
  /** En el orden en que llegaron: la app las manda en el orden en que se cobraron. */
  readonly secuencias: readonly number[];
  readonly ultimaLlegada: Date;
}

/** Recibo provisional → factura, con las dos horas: cuándo se cobró (según el celular) y cuándo llegó. */
export interface VentaSinConexionRecibida {
  readonly ventaId: string;
  readonly usuarioId: string;
  readonly provisional: string;
  readonly numero: string;
  readonly total: string;
  /** null: la hora del celular era imposible. */
  readonly vendidaEn: Date | null;
  readonly recibidaEn: Date;
}
