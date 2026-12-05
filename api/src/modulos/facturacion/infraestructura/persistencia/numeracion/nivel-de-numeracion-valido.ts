import { esNivelDeNumeracion, type NivelDeNumeracion } from '../../../dominio/index.js';

/** La base solo guarda los cuatro niveles (CHECK de 0016); cualquier otro es un error de datos. */
export function nivelDeNumeracionValido(nivel: string): NivelDeNumeracion {
  if (!esNivelDeNumeracion(nivel)) throw new Error(`Nivel de numeración desconocido: ${nivel}`);
  return nivel;
}
