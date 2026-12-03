import type { NotaElectronica } from '../../../dominio/index.js';
import { el, grupo, type NodoXml } from '../xml/escritor-xml.js';

/** cac:DiscrepancyResponse: qué factura se corrige, con qué concepto de la DIAN y por qué (motivo de quien corrige). */
export function discrepanciaUbl(nota: NotaElectronica): NodoXml {
  return grupo('cac:DiscrepancyResponse', [
    el('cbc:ReferenceID', nota.referencia.numero),
    el('cbc:ResponseCode', nota.codigoDelConcepto),
    el('cbc:Description', nota.motivo),
  ]);
}

/** cac:BillingReference: la factura aceptada, con su número, su CUFE y su fecha (anexo 13.2.1). */
export function referenciaALaFacturaUbl({ referencia }: NotaElectronica): NodoXml {
  return grupo('cac:BillingReference', [
    grupo('cac:InvoiceDocumentReference', [
      el('cbc:ID', referencia.numero),
      el('cbc:UUID', referencia.cufe, { schemeName: 'CUFE-SHA384' }),
      el('cbc:IssueDate', referencia.fecha),
    ]),
  ]);
}
