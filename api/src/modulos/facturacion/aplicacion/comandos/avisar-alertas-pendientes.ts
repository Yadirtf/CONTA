import { FallaDeCorreo } from '../correo/falla-de-correo.js';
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
    /** Deja rastro de un aviso que no salió (hallazgo B1): solo ids y el tipo de falla, nunca la dirección. */
    private readonly alFallar: (falla: { empresaId: string; envioId: string; nivel: string; tipo: string }) => void = () => undefined,
  ) {}

  async ejecutar(limite = LOTE_DE_AVISOS): Promise<ResumenDelLote> {
    if (!this.activo) return { tomados: 0, conError: 0 };
    const pendientes = await this.fuente.tomarVencidas(limite);
    let conError = 0;
    for (const alerta of pendientes) {
      try {
        await this.avisar.ejecutar(alerta);
      } catch (error) {
        conError += 1;
        this.alFallar({ empresaId: alerta.empresaId.valor, envioId: alerta.envioId, nivel: alerta.nivel, tipo: tipoDeFalla(error) });
      }
    }
    return { tomados: pendientes.length, conError };
  }
}

/** El código de una falla de correo, o el nombre del error. Nunca el mensaje, que podría traer la dirección. */
function tipoDeFalla(error: unknown): string {
  if (error instanceof FallaDeCorreo) return error.codigo;
  return error instanceof Error ? error.name : 'desconocida';
}
