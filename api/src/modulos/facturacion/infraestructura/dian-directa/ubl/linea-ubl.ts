import type { LineaDeFactura } from '../../../dominio/index.js';
import { el, grupo, type NodoXml } from '../xml/escritor-xml.js';
import { PESOS } from './constantes-dian.js';
import { subtotalDeIva } from './impuestos-ubl.js';
import { monto } from './montos.js';

/** Nombres de la línea y de su cantidad según el documento: factura, nota crédito o nota débito. */
export interface NombresDeLinea {
  readonly linea: 'cac:InvoiceLine' | 'cac:CreditNoteLine' | 'cac:DebitNoteLine';
  readonly cantidad: 'cbc:InvoicedQuantity' | 'cbc:CreditedQuantity' | 'cbc:DebitedQuantity';
}

const DE_LA_FACTURA: NombresDeLinea = { linea: 'cac:InvoiceLine', cantidad: 'cbc:InvoicedQuantity' };

/** Una línea del documento; se numeran desde 1 en su orden. Las notas solo cambian los dos nombres (HU-06.03). */
export function lineaUbl(l: LineaDeFactura, indice: number, nombres: NombresDeLinea = DE_LA_FACTURA): NodoXml {
  return grupo(nombres.linea, [
    el('cbc:ID', String(indice + 1)),
    el(nombres.cantidad, l.cantidad.aTexto(), { unitCode: l.unidad }),
    el('cbc:LineExtensionAmount', monto(l.valor), PESOS),
    // Lo excluido del IVA no causa el impuesto: su línea no lleva TaxTotal (sí lo lleva lo exento, al 0 %).
    l.tarifaIva !== null &&
      grupo('cac:TaxTotal', [el('cbc:TaxAmount', monto(l.iva), PESOS), subtotalDeIva(l.valor, l.iva, l.tarifaIva)]),
    grupo('cac:Item', [
      el('cbc:Description', l.descripcion),
      l.codigo !== null && grupo('cac:StandardItemIdentification', [el('cbc:ID', l.codigo, { schemeID: '999' })]),
    ]),
    grupo('cac:Price', [
      el('cbc:PriceAmount', l.precioUnitario.monto.aTexto(2), PESOS), // hasta 6 decimales (tabla 5)
      el('cbc:BaseQuantity', '1', { unitCode: l.unidad }),
    ]),
  ]);
}
