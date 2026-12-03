// HU-06.04: el plazo legal para que un documento emitido llegue a la DIAN cuando ella no responde
// (contingencia). Puro: el procesador lo usa para levantar alertas y la API para contarle al dueño.

const HORA = 60 * 60 * 1000;

/**
 * Horas para transmitir lo emitido mientras la DIAN no respondía (resolución de facturación electrónica vigente).
 * Si el contador confirma otro plazo, solo cambia esta constante.
 */
export const PLAZO_LEGAL_DE_CONTINGENCIA_MS = 48 * HORA;

/** Cuánto antes del plazo se avisa: con la mitad del plazo encima ya hay que revisar. */
export const AVISO_ANTES_DEL_PLAZO_MS = 24 * HORA;

/**
 * - en-plazo: todavía no hay que avisar.
 * - por-vencer: quedan 24 horas o menos para el plazo legal.
 * - vencido: pasó el plazo y el documento sigue sin llegar a la DIAN.
 */
export const NIVELES_DE_CONTINGENCIA = ['en-plazo', 'por-vencer', 'vencido'] as const;
export type NivelDeContingencia = (typeof NIVELES_DE_CONTINGENCIA)[number];

/** Hasta cuándo hay para que la DIAN reciba el documento. */
export function vencimientoDeContingencia(solicitadoEn: Date): Date {
  return new Date(solicitadoEn.getTime() + PLAZO_LEGAL_DE_CONTINGENCIA_MS);
}

export function nivelDeContingencia(solicitadoEn: Date, ahora: Date): NivelDeContingencia {
  const restante = vencimientoDeContingencia(solicitadoEn).getTime() - ahora.getTime();
  if (restante <= 0) return 'vencido';
  return restante <= AVISO_ANTES_DEL_PLAZO_MS ? 'por-vencer' : 'en-plazo';
}
