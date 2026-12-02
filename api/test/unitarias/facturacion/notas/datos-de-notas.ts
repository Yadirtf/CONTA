import { DecimalExacto, desglosarDesdeTotal, Dinero, ErrorDominio } from '../../../../src/compartido/dominio/index.js';
import {
  type Acreditado,
  lineaDeVenta,
  NotaDeAjuste,
  NumeroDeFactura,
  type PedidoDeNota,
  pedidoDeNota,
  type ReferenciaALaFactura,
  Venta,
} from '../../../../src/modulos/facturacion/dominio/index.js';
import { arroz, gaseosa } from '../ventas/apoyo.js';
import { adquirenteDePrueba } from '../datos-de-prueba.js';

// Datos ficticios de las notas (HU-06.03): una venta de 3 gaseosas (IVA 19 %) y 2 arroces (excluido).

export const VENTA_ID = '33333333-3333-4333-8333-333333333333';
export const NOTA_ID = '44444444-4444-4444-8444-444444444444';
export const USUARIO = '55555555-5555-4555-8555-555555555555';
export const CUFE = 'a'.repeat(96);

export function ventaDePrueba(): Venta {
  return Venta.guardada({
    id: VENTA_ID,
    huella: 'f'.repeat(64),
    numero: NumeroDeFactura.de('SETP', 990000010),
    clase: 'factura',
    emitidaEn: new Date('2026-11-20T15:00:00Z'),
    comprador: adquirenteDePrueba(),
    lineas: [lineaDeVenta(gaseosa(), '3'), lineaDeVenta(arroz(), '2')],
    medioDePago: 'efectivo',
    creadaPor: USUARIO,
  });
}

export const referenciaDePrueba = (): ReferenciaALaFactura => ({ numero: 'SETP990000010', cufe: CUFE, fecha: '2026-11-20' });

/** Pedido con valores por omisión; `extra` reemplaza lo que haga falta. */
export function pedido(extra: Partial<Record<'tipo' | 'concepto' | 'motivo', unknown>> & { lineas?: unknown[] } = {}): PedidoDeNota {
  return pedidoDeNota({
    id: NOTA_ID,
    ventaId: VENTA_ID,
    tipo: 'credito',
    concepto: 'devolucion',
    motivo: 'El cliente devolvió una gaseosa',
    lineas: [{ orden: 1, cantidad: '1' }],
    ...extra,
  });
}

export const acreditado = (cantidad: string, base: string, iva: string): Acreditado => ({
  cantidad: DecimalExacto.desde(cantidad),
  base: Dinero.de(base),
  iva: Dinero.de(iva),
});

/** Una nota crédito registrada desde unas líneas ya calculadas. */
export function notaCredito(lineas: Parameters<typeof NotaDeAjuste.registrar>[0]['lineas'], consecutivo = 1): NotaDeAjuste {
  return NotaDeAjuste.registrar({
    id: NOTA_ID,
    huella: 'e'.repeat(64),
    ventaId: VENTA_ID,
    tipo: 'credito',
    concepto: 'devolucion',
    motivo: 'El cliente devolvió una gaseosa',
    numero: NumeroDeFactura.de('NC', consecutivo),
    emitidaEn: new Date('2026-11-23T14:30:00Z'),
    lineas,
    creadaPor: USUARIO,
  });
}

export { desglosarDesdeTotal };

export function codigo(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    return e instanceof ErrorDominio ? e.codigo : `otro: ${String(e)}`;
  }
  return 'ninguno';
}
