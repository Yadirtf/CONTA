import type { FuenteDeAlertasPorAvisar } from '../puertos/avisos-de-alertas.js';
import type { AvisarAlertaDeContingencia } from './avisar-alerta-de-contingencia.js';
import type { ResumenDelLote } from './procesar-trabajos-vencidos.js';

export const LOTE_DE_AVISOS = 10;

/**
 * HU-06.04: avisa las alertas de contingencia que ya toca, de todas las empresas, cada una con su empresa. Lo llaman
 * el despertador y el endpoint interno. Sin destinatario o sin proveedor de correo, las alertas esperan sin gastar intentos.
 */
export class AvisarAlertasPendientes {
  constructor(
    private readonly fuente: FuenteDeAlertasPorAvisar,
    private readonly avisar: Pick<AvisarAlertaDeContingencia, 'ejecutar'>,
    private readonly activo: boolean,
  ) {}

  async ejecutar(limite = LOTE_DE_AVISOS): Promise<ResumenDelLote> {
    if (!this.activo) return { tomados: 0, conError: 0 };
    const pendientes = await this.fuente.tomarVencidas(limite);
    let conError = 0;
    for (const alerta of pendientes) {
      try {
        await this.avisar.ejecutar(alerta);
      } catch {
        conError += 1;
      }
    }
    return { tomados: pendientes.length, conError };
  }
}
