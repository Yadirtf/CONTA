import type { DecimalExacto, Desglose, TratamientoDeIva } from '../../../../compartido/dominio/index.js';

/**
 * Una línea de la nota, ya calculada. La de crédito apunta a la línea de la factura que corrige (`ordenDeVenta`);
 * el cargo de una nota débito no apunta a ninguna. `cantidadDevuelta` es lo que vuelve al negocio: solo la
 * devolución y la anulación gastan unidades de la factura; la rebaja y el débito llevan 0.
 */
export interface LineaDeNota {
  readonly ordenDeVenta: number | null;
  readonly descripcion: string;
  readonly codigo: string | null;
  /** Código UN/ECE de la unidad. */
  readonly unidad: string;
  /** La cantidad que va en el XML (CreditedQuantity o DebitedQuantity). */
  readonly cantidad: DecimalExacto;
  readonly cantidadDevuelta: DecimalExacto;
  readonly iva: TratamientoDeIva;
  readonly desglose: Desglose;
}

/** Lo que ya se acreditó de una línea de la factura en notas crédito anteriores. */
export interface Acreditado {
  readonly cantidad: DecimalExacto;
  readonly base: Desglose['base'];
  readonly iva: Desglose['iva'];
}
