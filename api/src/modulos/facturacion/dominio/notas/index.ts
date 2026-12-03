// Notas crédito y débito sobre una venta (HU-06.03).
export {
  CODIGO_DIAN_DEL_CONCEPTO,
  CONCEPTOS_DE_CREDITO,
  CONCEPTOS_DE_DEBITO,
  conceptoDeNota,
  type ConceptoDeNota,
  devuelveMercancia,
  NOMBRE_DEL_CONCEPTO,
} from './concepto-de-nota.js';
export { cargosDeDebito } from './cargos-de-debito.js';
export {
  exigirAnulacionPermitida,
  exigirDebitoPermitido,
  type HistorialDeLaFactura,
  MAXIMO_DE_DEBITOS_POR_FACTURA,
} from './historial-de-la-factura.js';
export {
  MAXIMO_DE_CARGOS,
  MAXIMO_DE_NOTAS_POR_EMPRESA_AL_DIA,
  MAXIMO_DE_NOTAS_POR_FACTURA,
  MAXIMO_DE_NOTAS_POR_PERSONA_AL_DIA,
} from './limites-de-notas.js';
export type { Acreditado, LineaDeNota } from './linea-de-nota.js';
export { lineasDeCredito } from './lineas-de-credito.js';
export { type DatosDeNota, NotaDeAjuste } from './nota-de-ajuste.js';
export { NotaElectronica, type ReferenciaALaFactura } from './nota-electronica.js';
export {
  type CargoPedido,
  type LineaDevuelta,
  type LineaRebajada,
  type PedidoDeNota,
  pedidoDeNota,
  textoCanonicoDeNota,
} from './pedido-de-nota.js';
export { NOMBRE_DE_LA_NOTA, PREFIJO_DE_NOTA, TIPOS_DE_NOTA, tipoDeNota, type TipoDeNota } from './tipo-de-nota.js';
