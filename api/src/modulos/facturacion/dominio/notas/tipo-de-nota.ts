import { ErrorDominio } from '../../../../compartido/dominio/index.js';

/**
 * Las notas que corrigen una factura ya aceptada por la DIAN (HU-06.03). La factura nunca se edita: la nota crédito
 * le resta (devolución, anulación, rebaja) y la nota débito le suma (intereses, gastos, un mayor valor).
 */
export const TIPOS_DE_NOTA = ['credito', 'debito'] as const;
export type TipoDeNota = (typeof TIPOS_DE_NOTA)[number];

export function tipoDeNota(valor: unknown): TipoDeNota {
  if (!(TIPOS_DE_NOTA as readonly unknown[]).includes(valor)) {
    throw new ErrorDominio('nota.tipo-invalido', 'La nota es credito o debito');
  }
  return valor as TipoDeNota;
}

/**
 * La DIAN no autoriza rangos para las notas: el software las numera solo, una serie por tipo y por empresa, sin
 * huecos ni repetidos. El número completo es prefijo + consecutivo: NC1, NC2… y ND1, ND2…
 */
export const PREFIJO_DE_NOTA: Readonly<Record<TipoDeNota, string>> = { credito: 'NC', debito: 'ND' };

/** El nombre que exige la norma: va en la app del modo contador y en el comprobante. */
export const NOMBRE_DE_LA_NOTA: Readonly<Record<TipoDeNota, string>> = {
  credito: 'Nota crédito electrónica',
  debito: 'Nota débito electrónica',
};
