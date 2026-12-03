import { ErrorDominio } from '../../../../compartido/dominio/index.js';

/**
 * HU-06.05 (ADR-0020): lo que dice el celular de una venta que hizo sin internet. El número provisional
 * (P-<dispositivo>-<secuencia>) es de su propia serie, no fiscal: el número de la factura y su hora los pone la API
 * al recibirla, porque la DIAN exige que la emisión coincida con la firma (regla FAD09e). La hora del celular es
 * declarada: se guarda para enlazar el recibo con la factura, nunca como fecha fiscal.
 */
export interface VentaSinConexion {
  /** 8 hexadecimales en mayúsculas, elegidos por la app una vez por instalación. */
  readonly dispositivo: string;
  /** Serie del celular, sin saltos. */
  readonly secuencia: number;
  readonly vendidaEn: Date;
}

const DISPOSITIVO = /^[0-9A-F]{8}$/;
const MAXIMA_SECUENCIA = 999_999;
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** Cuánto puede adelantarse el reloj del celular. */
export const ADELANTO_MAXIMO_MS = 5 * 60 * 1000;
/** Una venta sin conexión de hace más de esto ya no se recibe: el dueño la revisa en el celular. */
export const ANTIGUEDAD_MAXIMA_MS = 30 * 24 * 60 * 60 * 1000;

const invalida = () => new ErrorDominio('venta.sin-conexion-invalida', 'El número provisional de la venta no es válido');

/** Valida la forma de lo que manda la app. */
export function ventaSinConexion(datos: { dispositivo: unknown; secuencia: unknown; vendidaEn: unknown }): VentaSinConexion {
  const { dispositivo, secuencia, vendidaEn } = datos;
  if (typeof dispositivo !== 'string' || !DISPOSITIVO.test(dispositivo)) throw invalida();
  if (typeof secuencia !== 'number' || !Number.isInteger(secuencia) || secuencia < 1 || secuencia > MAXIMA_SECUENCIA) {
    throw invalida();
  }
  if (typeof vendidaEn !== 'string' || !FECHA_ISO.test(vendidaEn)) throw invalida();
  const fecha = new Date(vendidaEn);
  if (Number.isNaN(fecha.getTime())) throw invalida();
  return { dispositivo, secuencia, vendidaEn: fecha };
}

/**
 * La hora declarada no es del futuro (con un margen para relojes adelantados) ni de hace más de 30 días. No se
 * corrige: una hora imposible se rechaza y la venta sigue guardada en el celular.
 */
export function revisarHoraDeclarada(venta: VentaSinConexion, ahora: Date): void {
  const diferencia = ahora.getTime() - venta.vendidaEn.getTime();
  if (diferencia < -ADELANTO_MAXIMO_MS) {
    throw new ErrorDominio('venta.hora-del-celular', 'La hora del celular está adelantada: corrígela y vuelve a enviar');
  }
  if (diferencia > ANTIGUEDAD_MAXIMA_MS) {
    throw new ErrorDominio('venta.sin-conexion-vencida', 'Esta venta sin internet tiene más de 30 días: revísala con el dueño');
  }
}

/** «P-A1B2C3D4-0007»: lo que el cajero vio en el recibo provisional. */
export function numeroProvisional(venta: Pick<VentaSinConexion, 'dispositivo' | 'secuencia'>): string {
  return `P-${venta.dispositivo}-${String(venta.secuencia).padStart(4, '0')}`;
}
