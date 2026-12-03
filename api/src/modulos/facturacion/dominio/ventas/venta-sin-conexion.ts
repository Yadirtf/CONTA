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
  /** Serie de la persona en ese celular, sin saltos. */
  readonly secuencia: number;
  /** null si la hora del celular era imposible (ver `conHoraRevisada`): la venta se factura igual. */
  readonly vendidaEn: Date | null;
}

const DISPOSITIVO = /^[0-9A-F]{8}$/;
const MAXIMA_SECUENCIA = 999_999;
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** Cuánto puede adelantarse el reloj del celular. */
export const ADELANTO_MAXIMO_MS = 5 * 60 * 1000;
/** Una hora declarada más vieja que esto se toma como reloj dañado (un celular que se reinició sin red). */
export const ANTIGUEDAD_MAXIMA_MS = 30 * 24 * 60 * 60 * 1000;

const invalida = () => new ErrorDominio('venta.sin-conexion-invalida', 'El número provisional de la venta no es válido');

/** Valida la forma de lo que manda la app. Una fecha imposible (31 de noviembre, 24:00) no se corre: se rechaza. */
export function ventaSinConexion(datos: { dispositivo: unknown; secuencia: unknown; vendidaEn: unknown }): VentaSinConexion {
  const { dispositivo, secuencia, vendidaEn } = datos;
  if (typeof dispositivo !== 'string' || !DISPOSITIVO.test(dispositivo)) throw invalida();
  if (typeof secuencia !== 'number' || !Number.isInteger(secuencia) || secuencia < 1 || secuencia > MAXIMA_SECUENCIA) {
    throw invalida();
  }
  if (typeof vendidaEn !== 'string' || !FECHA_ISO.test(vendidaEn)) throw invalida();
  const fecha = new Date(vendidaEn);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 19) !== vendidaEn.slice(0, 19)) throw invalida();
  return { dispositivo, secuencia, vendidaEn: fecha };
}

/**
 * La hora declarada solo informa: nunca impide facturar una venta cobrada. Si es imposible (del futuro, más allá del
 * margen para relojes adelantados, o de hace más de 30 días) se descarta y el dueño ve «hora dudosa». Rechazarla
 * dejaría la venta sin factura para siempre, porque la hora ya quedó escrita en el celular.
 */
export function conHoraRevisada(venta: VentaSinConexion, ahora: Date): VentaSinConexion {
  if (venta.vendidaEn === null) return venta;
  const diferencia = ahora.getTime() - venta.vendidaEn.getTime();
  const posible = diferencia >= -ADELANTO_MAXIMO_MS && diferencia <= ANTIGUEDAD_MAXIMA_MS;
  return posible ? venta : { ...venta, vendidaEn: null };
}

/** «P-A1B2C3D4-0007»: lo que el cajero vio en el recibo provisional. */
export function numeroProvisional(venta: Pick<VentaSinConexion, 'dispositivo' | 'secuencia'>): string {
  return `P-${venta.dispositivo}-${String(venta.secuencia).padStart(4, '0')}`;
}
