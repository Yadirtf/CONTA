import { Dinero } from '../../../../compartido/dominio/index.js';
import { TARIFAS_IVA, type TarifaIva } from '../objetos-valor/tarifa-iva.js';
import type { LineaDeFactura } from './linea-de-factura.js';

/** IVA de un documento agrupado por tarifa: base gravable y valor (suma de las líneas). */
export interface SubtotalIva {
  readonly tarifa: TarifaIva;
  readonly base: Dinero;
  readonly valor: Dinero;
}

/** Totales de un documento electrónico (factura, tiquete POS o nota): siempre salen de sus líneas. */
export interface TotalesDeLineas {
  readonly totalBruto: Dinero;
  readonly totalIva: Dinero;
  /** Suma de las bases de las tarifas de IVA (incluida la de 0 %): sin lo excluido. */
  readonly baseGravable: Dinero;
  readonly total: Dinero;
  readonly subtotalesIva: readonly SubtotalIva[];
}

export function totalesDeLineas(lineas: readonly LineaDeFactura[]): TotalesDeLineas {
  const totalBruto = Dinero.total(lineas.map((l) => l.valor));
  const totalIva = Dinero.total(lineas.map((l) => l.iva));
  const subtotalesIva = TARIFAS_IVA.flatMap((tarifa) => {
    const deLaTarifa = lineas.filter((l) => l.tarifaIva === tarifa);
    if (deLaTarifa.length === 0) return [];
    return [{ tarifa, base: Dinero.total(deLaTarifa.map((l) => l.valor)), valor: Dinero.total(deLaTarifa.map((l) => l.iva)) }];
  });
  return {
    totalBruto,
    totalIva,
    baseGravable: Dinero.total(subtotalesIva.map((s) => s.base)),
    total: totalBruto.sumar(totalIva),
    subtotalesIva,
  };
}
