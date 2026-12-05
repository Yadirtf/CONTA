import { correoDeNumeracion } from '../numeracion/correo-de-numeracion.js';
import type { AlertasDeNumeracion } from '../puertos/alertas-de-numeracion.js';
import type { EnviadorDeCorreo } from '../puertos/enviador-de-correo.js';

/** Alertas nuevas por pasada: de sobra para 500 empresas con dos clases y cuatro niveles. */
export const LOTE_DE_ALERTAS_DE_NUMERACION = 200;
/** Alertas por correo: un correo por pasada, legible. */
export const AVISOS_DE_NUMERACION_POR_CORREO = 20;

export interface ResumenDeNumeracion {
  readonly levantadas: number;
  readonly avisadas: number;
  readonly conError: number;
}

/**
 * HU-06.07: lo llama el despertador en cada pasada. Levanta las alertas de rango que falten (las calcula la base) y,
 * si hay destinatario y proveedor de correo, avisa a soporte las que tocan en un solo correo. Si el correo no sale,
 * las alertas vuelven a esperar con su espera exponencial; la falla queda en el registro sin la dirección.
 */
export class VigilarNumeracion {
  constructor(
    private readonly alertas: AlertasDeNumeracion,
    private readonly enviador: EnviadorDeCorreo,
    private readonly destinatario: string | null,
    private readonly alFallar: (tipo: string) => void = () => undefined,
  ) {}

  async ejecutar(): Promise<ResumenDeNumeracion> {
    const levantadas = await this.alertas.levantar(LOTE_DE_ALERTAS_DE_NUMERACION);
    if (this.destinatario === null) return { levantadas, avisadas: 0, conError: 0 };
    const avisos = await this.alertas.reservarAvisos(AVISOS_DE_NUMERACION_POR_CORREO);
    if (avisos.length === 0) return { levantadas, avisadas: 0, conError: 0 };
    try {
      await this.enviador.enviar(correoDeNumeracion(avisos, this.destinatario));
    } catch (error) {
      await this.alertas.cerrarAvisos(avisos, false);
      this.alFallar(error instanceof Error ? error.name : 'desconocida');
      return { levantadas, avisadas: 0, conError: avisos.length };
    }
    return { levantadas, avisadas: await this.alertas.cerrarAvisos(avisos, true), conError: 0 };
  }
}
