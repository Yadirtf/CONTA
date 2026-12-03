import type { NivelDeAlerta } from '../../../aplicacion/puertos/registro-de-alertas.js';

/** La base solo guarda estos dos (CHECK de 0014); cualquier otro es un error de datos. */
export function nivelDeAlertaValido(nivel: string): NivelDeAlerta {
  if (nivel !== 'por-vencer' && nivel !== 'vencido') throw new Error(`Nivel de alerta desconocido: ${nivel}`);
  return nivel;
}
