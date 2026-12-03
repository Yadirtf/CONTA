import { ErrorDominio } from '../../../../compartido/dominio/index.js';
import type { TipoDeNota } from './tipo-de-nota.js';

/**
 * Por qué se hace la nota: el concepto de corrección de la DIAN (anexo técnico 1.9, tablas 13.2.4 y 13.2.5), que va
 * en cac:DiscrepancyResponse/cbc:ResponseCode. Cada concepto decide qué líneas lleva la nota:
 * - devolucion: el comprador devolvió parte de lo que compró (cantidades de las líneas de la factura).
 * - anulacion: se anula toda la factura (todas sus líneas, completas). Solo si no tiene otra nota crédito.
 * - rebaja y ajuste-de-precio: un menor valor sobre líneas de la factura, sin devolver mercancía.
 * - intereses, gastos, cambio-de-valor y otros (débito): cargos nuevos con su descripción, valor e IVA.
 * Los descuentos comerciales por pronto pago y por volumen (conceptos 5 y 6 de crédito) quedan para EP-12.
 */
export const CONCEPTOS_DE_CREDITO = ['devolucion', 'anulacion', 'rebaja', 'ajuste-de-precio'] as const;
export const CONCEPTOS_DE_DEBITO = ['intereses', 'gastos', 'cambio-de-valor', 'otros'] as const;
export type ConceptoDeCredito = (typeof CONCEPTOS_DE_CREDITO)[number];
export type ConceptoDeDebito = (typeof CONCEPTOS_DE_DEBITO)[number];
export type ConceptoDeNota = ConceptoDeCredito | ConceptoDeDebito;

/** Código de la DIAN de cada concepto. Los de crédito y débito se numeran aparte. */
export const CODIGO_DIAN_DEL_CONCEPTO: Readonly<Record<ConceptoDeNota, string>> = {
  devolucion: '1',
  anulacion: '2',
  rebaja: '3',
  'ajuste-de-precio': '4',
  intereses: '1',
  gastos: '2',
  'cambio-de-valor': '3',
  otros: '4',
};

/** El nombre del concepto como lo pide la DIAN (va en el comprobante y en el modo contador). */
export const NOMBRE_DEL_CONCEPTO: Readonly<Record<ConceptoDeNota, string>> = {
  devolucion: 'Devolución parcial de los bienes y/o no aceptación parcial del servicio',
  anulacion: 'Anulación de factura electrónica',
  rebaja: 'Rebaja o descuento parcial o total',
  'ajuste-de-precio': 'Ajuste de precio',
  intereses: 'Intereses',
  gastos: 'Gastos por cobrar',
  'cambio-de-valor': 'Cambio del valor',
  otros: 'Otros',
};

export function conceptoDeNota(tipo: TipoDeNota, valor: unknown): ConceptoDeNota {
  const validos: readonly string[] = tipo === 'credito' ? CONCEPTOS_DE_CREDITO : CONCEPTOS_DE_DEBITO;
  if (typeof valor !== 'string' || !validos.includes(valor)) {
    throw new ErrorDominio('nota.concepto-invalido', `El concepto de una nota ${tipo === 'credito' ? 'crédito' : 'débito'} es: ${validos.join(', ')}`);
  }
  return valor as ConceptoDeNota;
}

/** ¿El concepto devuelve mercancía? Solo entonces la nota gasta cantidades de las líneas de la factura. */
export function devuelveMercancia(concepto: ConceptoDeNota): boolean {
  return concepto === 'devolucion' || concepto === 'anulacion';
}
