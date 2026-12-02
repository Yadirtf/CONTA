import type { TipoDeNota } from '../../../dominio/index.js';
import type { NombresDeLinea } from './linea-ubl.js';

/**
 * Lo que distingue en el XML a cada nota (anexo técnico 1.9, secciones 13.2 y 13.3; esquemas UBL-CreditNote-2.1 y
 * UBL-DebitNote-2.1). Las dos referencian una factura electrónica: CustomizationID 20 (crédito) y 30 (débito).
 * La nota débito no tiene código de tipo en UBL 2.1 y su total se llama RequestedMonetaryTotal.
 */
export interface PerfilDeNota {
  readonly raiz: 'CreditNote' | 'DebitNote';
  readonly espacio: string;
  readonly personalizacion: '20' | '30';
  readonly perfil: string;
  /** cbc:CreditNoteTypeCode 91; la nota débito no lo lleva. */
  readonly codigoDeTipo: '91' | null;
  readonly nombresDeLinea: NombresDeLinea;
  readonly total: 'cac:LegalMonetaryTotal' | 'cac:RequestedMonetaryTotal';
}

export const PERFILES_DE_NOTA: Readonly<Record<TipoDeNota, PerfilDeNota>> = {
  credito: {
    raiz: 'CreditNote',
    espacio: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
    personalizacion: '20',
    perfil: 'DIAN 2.1: Nota Crédito de Factura Electrónica de Venta',
    codigoDeTipo: '91',
    nombresDeLinea: { linea: 'cac:CreditNoteLine', cantidad: 'cbc:CreditedQuantity' },
    total: 'cac:LegalMonetaryTotal',
  },
  debito: {
    raiz: 'DebitNote',
    espacio: 'urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2',
    personalizacion: '30',
    perfil: 'DIAN 2.1: Nota Débito de Factura Electrónica de Venta',
    codigoDeTipo: null,
    nombresDeLinea: { linea: 'cac:DebitNoteLine', cantidad: 'cbc:DebitedQuantity' },
    total: 'cac:RequestedMonetaryTotal',
  },
};
