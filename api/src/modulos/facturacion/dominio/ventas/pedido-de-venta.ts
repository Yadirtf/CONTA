import { ErrorDominio } from '../../../../compartido/dominio/index.js';
import { preferenciaDeDocumento, type PreferenciaDeDocumento } from '../documentos/eleccion-del-documento.js';
import { MAXIMO_DE_LINEAS } from './limites-de-ventas.js';
import { medioDePago, type MedioDePago } from './medio-de-pago.js';
import type { VentaSinConexion } from './venta-sin-conexion.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Lo que pide la app: qué productos y cuántos, a nombre de quién y cómo pagó. Nunca trae precios ni impuestos. */
export interface PedidoDeVenta {
  /** Lo elige la app: repetir el envío no crea dos ventas. */
  readonly id: string;
  readonly lineas: readonly { readonly productoId: string; readonly cantidad: string }[];
  /** Un comprador del catálogo; null es consumidor final. */
  readonly compradorId: string | null;
  readonly medioDePago: MedioDePago;
  /** `automatico` (tiquete POS si se puede) o `factura` (el comprador la pidió). HU-06.02. */
  readonly documento: PreferenciaDeDocumento;
  /**
   * HU-06.05: la venta se hizo sin internet y llega al volver la conexión. No entra en la huella: si la petición
   * con señal llegó y se perdió la respuesta, el reenvío desde la cola del celular es el mismo pedido.
   */
  readonly sinConexion: VentaSinConexion | null;
}

/** Valida la forma del pedido. Un producto repetido se rechaza: la cantidad va en una sola línea. */
export function pedidoDeVenta(datos: {
  id: string;
  lineas: readonly { productoId: string; cantidad: string }[];
  compradorId: string | null;
  medioDePago: unknown;
  /** Si no viene: automatico. */
  documento?: unknown;
  /** Ya validada (venta-sin-conexion.ts). Si no viene: una venta con señal. */
  sinConexion?: VentaSinConexion | null;
}): PedidoDeVenta {
  if (!UUID.test(datos.id)) throw new ErrorDominio('venta.id-invalido', 'El id de la venta es un UUID en minúsculas');
  if (datos.lineas.length === 0 || datos.lineas.length > MAXIMO_DE_LINEAS) {
    throw new ErrorDominio('venta.lineas-invalidas', `La venta lleva de 1 a ${MAXIMO_DE_LINEAS} productos`);
  }
  if (datos.lineas.some((l) => !UUID.test(l.productoId))) {
    throw new ErrorDominio('venta.producto-invalido', 'Cada producto se identifica con su id');
  }
  if (new Set(datos.lineas.map((l) => l.productoId)).size !== datos.lineas.length) {
    throw new ErrorDominio('venta.producto-repetido', 'Cada producto va una sola vez, con su cantidad');
  }
  if (datos.compradorId !== null && !UUID.test(datos.compradorId)) {
    throw new ErrorDominio('venta.comprador-invalido', 'El comprador se identifica con su id');
  }
  return {
    id: datos.id,
    lineas: datos.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidad })),
    compradorId: datos.compradorId,
    medioDePago: medioDePago(datos.medioDePago),
    documento: preferenciaDeDocumento(datos.documento ?? 'automatico'),
    sinConexion: datos.sinConexion ?? null,
  };
}

/**
 * Texto canónico del pedido, del que sale su huella: el mismo pedido da siempre el mismo texto. Sirve para que el
 * mismo id con otro contenido no pase por un reintento.
 */
export function textoCanonicoDe(pedido: PedidoDeVenta): string {
  const base = [pedido.id, pedido.compradorId, pedido.medioDePago, pedido.lineas.map((l) => [l.productoId, l.cantidad])];
  // `automatico` no entra: así un pedido de antes del POS (HU-06.02) conserva su huella y su reintento sigue siendo
  // el mismo pedido. `factura` sí entra: pedir factura es otro pedido.
  return JSON.stringify(pedido.documento === 'factura' ? [...base, 'factura'] : base);
}
