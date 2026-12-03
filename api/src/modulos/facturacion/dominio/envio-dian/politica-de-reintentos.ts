// Esperas entre intentos con la DIAN: exponenciales con techo. Son puras para probarlas sin reloj.

const SEGUNDO = 1000;
const HORA = 60 * 60 * SEGUNDO;

/**
 * HU-06.04: mientras la DIAN no responda se sigue intentando, sin tope de llamadas, hasta este tiempo desde que
 * se pidió el envío. Pasa de sobra el plazo legal de contingencia (48 horas) para que una caída larga no pierda
 * la venta; después el envío queda fallido y lo revisa una persona.
 */
export const TIEMPO_MAXIMO_DE_REINTENTOS_MS = 7 * 24 * HORA;

/** Tras una falla de red o de la DIAN: 30 s, 1 min, 2 min... hasta 1 hora. */
export function esperaTrasFalla(fallasSeguidas: number): number {
  return Math.min(30 * SEGUNDO * 2 ** Math.max(0, fallasSeguidas - 1), HORA);
}

/** Mientras la DIAN valida: 5 s, 10 s, 20 s... hasta 5 minutos. */
export function esperaDeConsulta(consultas: number): number {
  return Math.min(5 * SEGUNDO * 2 ** Math.max(0, consultas - 1), 5 * 60 * SEGUNDO);
}

/** ¿Se agotó el tiempo para reintentar? Cuenta desde la solicitud, no por número de llamadas. */
export function seAgotaronLosReintentos(solicitadoEn: Date, proximoIntento: Date): boolean {
  return proximoIntento.getTime() - solicitadoEn.getTime() > TIEMPO_MAXIMO_DE_REINTENTOS_MS;
}
