import {
  DecimalExacto,
  type Desglose,
  desglosarDesdeTotal,
  Dinero,
  ErrorDominio,
} from '../../../../compartido/dominio/index.js';
import type { LineaDeVenta } from '../ventas/linea-de-venta.js';
import type { Acreditado, LineaDeNota } from './linea-de-nota.js';
import type { LineaDevuelta, LineaRebajada, PedidoDeNota } from './pedido-de-nota.js';

const CANTIDAD = /^\d{1,7}(\.\d{1,6})?$/;
const VALOR = /^\d{1,10}(\.\d{1,2})?$/;
const UNO = DecimalExacto.desde('1');
const CERO = DecimalExacto.desde('0');

type PedidoDeCredito = Extract<PedidoDeNota, { tipo: 'credito' }>;

/**
 * Las líneas de una nota crédito sobre la venta (HU-06.03). Precio, IVA y unidad salen siempre de la línea de la
 * factura, nunca del pedido. Nada pasa del saldo de cada línea: lo vendido menos lo que ya se acreditó.
 * - Devolver todo lo que queda de una línea acredita exactamente su saldo (base e IVA): los redondeos de las
 *   devoluciones parciales nunca dejan ni quitan un centavo.
 * - Devolver una parte separa precio con IVA × cantidad con la misma regla de la venta (HU-05.02).
 */
export function lineasDeCredito(
  vendidas: readonly LineaDeVenta[],
  pedido: PedidoDeCredito,
  acreditado: ReadonlyMap<number, Acreditado>,
): LineaDeNota[] {
  if (pedido.concepto === 'anulacion') {
    if (acreditado.size > 0) {
      throw new ErrorDominio('nota.factura-con-notas', 'La factura ya tiene notas crédito: devuelve solo lo que falta');
    }
    return vendidas.map((l, i) => lineaDevuelta(l, i + 1, l.cantidad, l.desglose));
  }
  if (pedido.concepto === 'devolucion') return pedido.devoluciones.map((d) => devolucion(vendidas, d, acreditado));
  return pedido.rebajas.map((r) => rebaja(vendidas, r, acreditado));
}

function devolucion(vendidas: readonly LineaDeVenta[], pedida: LineaDevuelta, acreditado: ReadonlyMap<number, Acreditado>): LineaDeNota {
  const linea = lineaVendida(vendidas, pedida.orden);
  const saldo = saldoDe(linea, acreditado.get(pedida.orden));
  if (!CANTIDAD.test(pedida.cantidad)) throw cantidadInvalida();
  const cantidad = DecimalExacto.desde(pedida.cantidad);
  if (cantidad.esCero()) throw cantidadInvalida();
  if (cantidad.comparar(saldo.cantidad) > 0) {
    throw new ErrorDominio('nota.cantidad-excede', `Del producto ${pedida.orden} solo quedan ${saldo.cantidad.aTexto()} por devolver`);
  }
  const todoLoQueQueda = cantidad.esIgualA(saldo.cantidad);
  const desglose = todoLoQueQueda
    ? desgloseDelSaldo(saldo)
    : desglosarDesdeTotal(linea.articulo.precio.multiplicarPor(cantidad), linea.articulo.iva);
  if (!todoLoQueQueda && desglose.total.esCero()) throw cantidadInvalida();
  exigirDentroDelSaldo(desglose, saldo, pedida.orden);
  return lineaDevuelta(linea, pedida.orden, cantidad, desglose);
}

function rebaja(vendidas: readonly LineaDeVenta[], pedida: LineaRebajada, acreditado: ReadonlyMap<number, Acreditado>): LineaDeNota {
  const linea = lineaVendida(vendidas, pedida.orden);
  const saldo = saldoDe(linea, acreditado.get(pedida.orden));
  if (!VALOR.test(pedida.valor) || Dinero.de(pedida.valor).esCero()) {
    throw new ErrorDominio('nota.valor-invalido', 'La rebaja es un valor en pesos mayor que cero, con hasta 2 decimales');
  }
  const valor = Dinero.de(pedida.valor);
  const desglose = valor.esIgualA(saldo.base.sumar(saldo.iva))
    ? desgloseDelSaldo(saldo)
    : desglosarDesdeTotal(valor, linea.articulo.iva);
  exigirDentroDelSaldo(desglose, saldo, pedida.orden);
  return {
    ordenDeVenta: pedida.orden,
    // Se corta por letras, nunca por la mitad de un emoji (hallazgo B5).
    descripcion: [...`Rebaja: ${linea.articulo.nombre}`].slice(0, 300).join(''),
    codigo: linea.articulo.codigo,
    unidad: '94',
    cantidad: UNO,
    cantidadDevuelta: CERO,
    iva: linea.articulo.iva,
    desglose,
  };
}

function lineaDevuelta(linea: LineaDeVenta, orden: number, cantidad: DecimalExacto, desglose: Desglose): LineaDeNota {
  const { articulo } = linea;
  return {
    ordenDeVenta: orden,
    descripcion: articulo.nombre,
    codigo: articulo.codigo,
    unidad: articulo.unidad,
    cantidad,
    cantidadDevuelta: cantidad,
    iva: articulo.iva,
    desglose,
  };
}

function lineaVendida(vendidas: readonly LineaDeVenta[], orden: number): LineaDeVenta {
  const linea = vendidas[orden - 1];
  if (!linea) throw new ErrorDominio('nota.linea-no-encontrada', `La factura no tiene producto ${orden}`);
  return linea;
}

/** Lo que queda de la línea: lo vendido menos lo acreditado. */
function saldoDe(linea: LineaDeVenta, previo: Acreditado | undefined): Acreditado {
  if (!previo) return { cantidad: linea.cantidad, base: linea.desglose.base, iva: linea.desglose.iva };
  return {
    cantidad: linea.cantidad.restar(previo.cantidad),
    base: linea.desglose.base.restar(previo.base),
    iva: linea.desglose.iva.restar(previo.iva),
  };
}

const desgloseDelSaldo = (saldo: Acreditado): Desglose => ({ base: saldo.base, iva: saldo.iva, total: saldo.base.sumar(saldo.iva) });

function exigirDentroDelSaldo(desglose: Desglose, saldo: Acreditado, orden: number): void {
  if (desglose.total.esCero() || desglose.base.comparar(saldo.base) > 0 || desglose.iva.comparar(saldo.iva) > 0) {
    throw new ErrorDominio('nota.valor-excede', `El producto ${orden} ya no tiene ese saldo por acreditar`);
  }
}

const cantidadInvalida = () =>
  new ErrorDominio('nota.cantidad-invalida', 'La cantidad es mayor que cero, con hasta 6 decimales, y vale al menos un centavo');
