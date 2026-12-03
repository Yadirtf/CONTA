/**
 * HU-06.05 (ADR-0020): la serie de recibos provisionales de un celular, para la trazabilidad del dueño. La serie
 * empieza en 1 y no salta; un número que falta es una venta que todavía no llega a la API (sigue en el celular) o que
 * se borró del teléfono. Puro: lo que se ve en la pantalla y lo que se prueba sin base.
 */
export interface ResumenDeLaSerie {
  readonly recibidas: number;
  /** El número más alto que llegó. */
  readonly ultima: number;
  /** Los primeros números que faltan, de menor a mayor (como mucho `MAXIMO_DE_FALTANTES_A_MOSTRAR`). */
  readonly faltan: readonly number[];
  /** Cuántos faltan en total. */
  readonly totalQueFalta: number;
}

export const MAXIMO_DE_FALTANTES_A_MOSTRAR = 50;

/** Resume las secuencias recibidas de un celular (sin repetidos: la base no los admite). */
export function resumenDeLaSerie(secuencias: readonly number[]): ResumenDeLaSerie {
  const recibidas = new Set(secuencias);
  const ultima = Math.max(0, ...recibidas);
  const faltan: number[] = [];
  for (let n = 1; n <= ultima && faltan.length < MAXIMO_DE_FALTANTES_A_MOSTRAR; n++) if (!recibidas.has(n)) faltan.push(n);
  return { recibidas: recibidas.size, ultima, faltan, totalQueFalta: ultima - recibidas.size };
}
