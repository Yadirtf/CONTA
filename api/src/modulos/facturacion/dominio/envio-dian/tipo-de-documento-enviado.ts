import { ErrorDominio } from '../../../../compartido/dominio/index.js';

/**
 * Qué documento UBL va en un envío a la DIAN, según su raíz: `factura` (Invoice: la factura y el tiquete POS),
 * `nota-credito` (CreditNote) o `nota-debito` (DebitNote), HU-06.03. Decide el prefijo del archivo (anexo 9.2: fv,
 * nc, nd). La base lo amarra al XML firmado, así que nadie puede mandar una nota con nombre de factura.
 */
export const TIPOS_DE_DOCUMENTO_ENVIADO = ['factura', 'nota-credito', 'nota-debito'] as const;
export type TipoDeDocumentoEnviado = (typeof TIPOS_DE_DOCUMENTO_ENVIADO)[number];

export function tipoDeDocumentoEnviado(valor: unknown): TipoDeDocumentoEnviado {
  if (!(TIPOS_DE_DOCUMENTO_ENVIADO as readonly unknown[]).includes(valor)) {
    throw new ErrorDominio('envio-dian.tipo-invalido', 'El envío es de una factura, una nota crédito o una nota débito');
  }
  return valor as TipoDeDocumentoEnviado;
}
