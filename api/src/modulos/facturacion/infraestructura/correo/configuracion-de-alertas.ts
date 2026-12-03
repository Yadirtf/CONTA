const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * HU-06.04: CORREO_DE_ALERTAS es la dirección de soporte que recibe las alertas de contingencia. Sin ella (o sin
 * proveedor de correo), las alertas quedan guardadas sin avisar y se leen en el endpoint interno.
 */
export function correoDeAlertasDesde(entorno: NodeJS.ProcessEnv): string | null {
  const correo = entorno.CORREO_DE_ALERTAS?.trim();
  return correo && correo.length <= 254 && CORREO.test(correo) ? correo : null;
}
