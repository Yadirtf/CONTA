import { type Dinero, ErrorDominio } from '../../../../compartido/dominio/index.js';
import type { ConceptoDeNota } from './concepto-de-nota.js';

/** Notas débito de una misma factura: más que esto es un error o un abuso, y deja puestos para corregirla. */
export const MAXIMO_DE_DEBITOS_POR_FACTURA = 10;

/** Lo que ya pasó con una factura: lo vendido y lo que sus notas acreditaron y debitaron, con IVA. */
export interface HistorialDeLaFactura {
  readonly vendido: Dinero;
  readonly acreditado: Dinero;
  readonly debitado: Dinero;
  readonly notas: number;
  readonly debitos: number;
}

/**
 * La anulación devuelve la factura entera: solo si no tiene ninguna nota. Una nota débito tampoco se puede dejar
 * viva bajo una factura anulada; por eso, con notas previas, se corrige por partes (hallazgo M1 del atacante).
 */
export function exigirAnulacionPermitida(concepto: ConceptoDeNota, historial: HistorialDeLaFactura): void {
  if (concepto === 'anulacion' && historial.notas > 0) {
    throw new ErrorDominio('nota.factura-con-notas', 'Esta factura ya tiene notas: corrígela por partes, no se puede anular entera');
  }
}

/**
 * Una nota débito sube lo cobrado de una factura viva: no sobre una ya acreditada entera, no más de 10 por factura y,
 * sumadas, no más que lo vendido (frena un cargo de $1.000 millones sobre una venta de $5.000; hallazgo M1).
 */
export function exigirDebitoPermitido(historial: HistorialDeLaFactura, nuevo: Dinero): void {
  if (historial.acreditado.monto.comparar(historial.vendido.monto) >= 0) {
    throw new ErrorDominio('nota.factura-anulada', 'Esta factura ya se devolvió entera: no se le pueden sumar cargos');
  }
  if (historial.debitos >= MAXIMO_DE_DEBITOS_POR_FACTURA) {
    throw new ErrorDominio('nota.limite-de-debitos', `Una factura admite hasta ${MAXIMO_DE_DEBITOS_POR_FACTURA} notas débito`);
  }
  if (historial.debitado.sumar(nuevo).monto.comparar(historial.vendido.monto) > 0) {
    throw new ErrorDominio('nota.debito-excede', 'Los cargos de las notas débito no pueden pasar del total de la factura');
  }
}
