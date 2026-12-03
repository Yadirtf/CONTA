import {
  DecimalExacto,
  desglosarDesdeTotal,
  Dinero,
  ErrorDominio,
  esTipoDeIva,
  textoLimpio,
  tratamientoDeIva,
} from '../../../../compartido/dominio/index.js';
import { TOTAL_MAXIMO } from '../ventas/limites-de-ventas.js';
import type { LineaDeNota } from './linea-de-nota.js';
import type { CargoPedido } from './pedido-de-nota.js';

const VALOR = /^\d{1,10}(\.\d{1,2})?$/;
const UNO = DecimalExacto.desde('1');
const CERO = DecimalExacto.desde('0');

/**
 * Los cargos de una nota débito (HU-06.03): intereses, gastos o un mayor valor que la factura no tenía. Cada uno
 * lleva su IVA (gravado al 19 o 5 %, exento o excluido) y su valor con el IVA incluido, separado con la regla del
 * catálogo: el comprador paga exactamente lo anunciado.
 */
export function cargosDeDebito(cargos: readonly CargoPedido[]): LineaDeNota[] {
  return cargos.map((cargo) => {
    const descripcion = textoLimpio(cargo.descripcion);
    const largo = [...descripcion].length; // Por letras, como char_length en la base (hallazgo B2).
    if (largo < 3 || largo > 300) {
      throw new ErrorDominio('nota.cargo-invalido', 'Cada cargo lleva una descripción de 3 a 300 letras');
    }
    if (!VALOR.test(cargo.valor) || Dinero.de(cargo.valor).esCero() || DecimalExacto.desde(cargo.valor).comparar(TOTAL_MAXIMO) > 0) {
      throw new ErrorDominio('nota.valor-invalido', 'Cada cargo vale más de cero y hasta $1.000.000.000, con hasta 2 decimales');
    }
    if (!esTipoDeIva(cargo.tipoDeIva)) throw new ErrorDominio('iva.tipo-invalido', 'El IVA del cargo es gravado, exento o excluido');
    const iva = tratamientoDeIva(cargo.tipoDeIva, cargo.tarifaIva);
    return {
      ordenDeVenta: null,
      descripcion,
      codigo: null,
      unidad: '94',
      cantidad: UNO,
      cantidadDevuelta: CERO,
      iva,
      desglose: desglosarDesdeTotal(Dinero.de(cargo.valor), iva),
    };
  });
}
