import { type EnvioDian, vencimientoDeContingencia } from '../../dominio/index.js';
import type { RegistroDeAlertas } from '../puertos/registro-de-alertas.js';

/**
 * HU-06.04: tras cada intento, si el documento sigue sin respuesta final y se acerca al plazo legal de contingencia
 * (o lo pasó), levanta la alerta de ese nivel. Devuelve true si es nueva: entonces hay un aviso por mandar.
 */
export async function levantarAlertaSiToca(envio: EnvioDian, alertas: RegistroDeAlertas, ahora: Date): Promise<boolean> {
  const nivel = envio.contingencia(ahora);
  if (nivel === null || nivel === 'en-plazo') return false;
  return alertas.levantar({ envioId: envio.id, nivel, venceEn: vencimientoDeContingencia(envio.solicitadoEn) });
}
