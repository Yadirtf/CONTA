import { ESTADOS_DEL_ENVIO, type EstadoDelEnvio } from '../../dominio/index.js';

/** El estado de un envío leído de la base. Uno que el dominio no conoce es un error de datos y se lanza. */
export function estadoDelEnvioValido(estado: string): EstadoDelEnvio {
  if (!(ESTADOS_DEL_ENVIO as readonly string[]).includes(estado)) throw new Error(`Estado de envío desconocido: ${estado}`);
  return estado as EstadoDelEnvio;
}
