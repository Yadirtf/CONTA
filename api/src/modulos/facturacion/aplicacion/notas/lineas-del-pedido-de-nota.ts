import { type Acreditado, cargosDeDebito, type LineaDeNota, lineasDeCredito, type PedidoDeNota, type Venta } from '../../dominio/index.js';

/** Las líneas de la nota: las de crédito salen de la venta y su saldo; las de débito, de los cargos pedidos. */
export function lineasDelPedidoDeNota(pedido: PedidoDeNota, venta: Venta, acreditado: ReadonlyMap<number, Acreditado>): LineaDeNota[] {
  return pedido.tipo === 'credito' ? lineasDeCredito(venta.datos.lineas, pedido, acreditado) : cargosDeDebito(pedido.cargos);
}
