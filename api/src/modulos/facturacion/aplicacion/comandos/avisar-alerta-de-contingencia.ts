import type { Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { correoDeAlerta, esperaDelAviso, MAXIMO_DE_INTENTOS_DE_AVISO, RESERVA_DEL_AVISO_MS } from '../alertas/correo-de-alerta.js';
import type { AlertaPorAvisar, RepositoriosDeAvisos } from '../puertos/avisos-de-alertas.js';
import type { EnviadorDeCorreo } from '../puertos/enviador-de-correo.js';

/**
 * HU-06.04: avisa a soporte por correo una alerta de contingencia. La reserva en la transacción de su empresa (nadie
 * más la avisa mientras tanto), manda el correo fuera de toda transacción y guarda el resultado: avisada, o aplazada
 * con espera exponencial. Los intentos se cuentan hasta un tope y después solo se espera (hallazgo B1).
 */
export class AvisarAlertaDeContingencia {
  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeAvisos>,
    private readonly enviador: EnviadorDeCorreo,
    private readonly destinatario: string,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(alerta: AlertaPorAvisar): Promise<void> {
    const contexto = { empresaId: alerta.empresaId };
    const hasta = new Date(this.reloj.ahora().getTime() + RESERVA_DEL_AVISO_MS);
    const guardada = await this.unidadDeTrabajo.ejecutar(contexto, ({ avisos }) => avisos.reservar(alerta.envioId, alerta.nivel, hasta));
    if (!guardada) return;

    const correo = correoDeAlerta({ ...alerta, empresaId: alerta.empresaId.valor }, guardada, this.destinatario);
    let falla: Error | null = null;
    try {
      await this.enviador.enviar(correo);
    } catch (error) {
      falla = error instanceof Error ? error : new Error('El aviso de la alerta no salió');
    }

    const ahora = this.reloj.ahora();
    await this.unidadDeTrabajo.ejecutar(contexto, async ({ avisos }) => {
      if (falla === null) {
        await avisos.marcarAvisada(alerta.envioId, alerta.nivel, ahora);
        return;
      }
      const intentos = Math.min(guardada.intentosDeAviso + 1, MAXIMO_DE_INTENTOS_DE_AVISO);
      await avisos.aplazar(alerta.envioId, alerta.nivel, intentos, new Date(ahora.getTime() + esperaDelAviso(intentos)));
    });
    if (falla !== null) throw falla;
  }
}
