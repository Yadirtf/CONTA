/**
 * HU-06.05 (ADR-0020): la serie de recibos provisionales de una persona en un celular, para la trazabilidad del dueño.
 * La serie empieza en 1, no salta y llega en orden (la app manda las ventas en el orden en que se cobraron):
 * - un número que falta es una venta que todavía no llega a la API (sigue en el celular) o que se borró del teléfono;
 * - un número que llega después de uno mayor llegó fuera de orden: una venta que estuvo atascada, o una venta puesta
 *   para tapar un salto. El dueño la revisa.
 * Puro: lo que se ve en la pantalla y lo que se prueba sin base.
 */
export interface ResumenDeLaSerie {
  readonly recibidas: number;
  /** El número más alto que llegó. */
  readonly ultima: number;
  /** Los primeros números que faltan, de menor a mayor (como mucho `MAXIMO_DE_NUMEROS_A_MOSTRAR`). */
  readonly faltan: readonly number[];
  /** Cuántos faltan en total. */
  readonly totalQueFalta: number;
  /** Los primeros números que llegaron después de uno mayor (como mucho `MAXIMO_DE_NUMEROS_A_MOSTRAR`). */
  readonly fueraDeOrden: readonly number[];
}

export const MAXIMO_DE_NUMEROS_A_MOSTRAR = 50;

/** Resume las secuencias de una serie, en el orden en que llegaron (sin repetidos: la base no los admite). */
export function resumenDeLaSerie(secuenciasEnOrdenDeLlegada: readonly number[]): ResumenDeLaSerie {
  const recibidas = new Set(secuenciasEnOrdenDeLlegada);
  const ultima = Math.max(0, ...recibidas);
  const faltan: number[] = [];
  for (let n = 1; n <= ultima && faltan.length < MAXIMO_DE_NUMEROS_A_MOSTRAR; n++) if (!recibidas.has(n)) faltan.push(n);
  const fueraDeOrden: number[] = [];
  let mayor = 0;
  for (const n of secuenciasEnOrdenDeLlegada) {
    if (n < mayor && fueraDeOrden.length < MAXIMO_DE_NUMEROS_A_MOSTRAR) fueraDeOrden.push(n);
    mayor = Math.max(mayor, n);
  }
  return { recibidas: recibidas.size, ultima, faltan, totalQueFalta: ultima - recibidas.size, fueraDeOrden };
}
