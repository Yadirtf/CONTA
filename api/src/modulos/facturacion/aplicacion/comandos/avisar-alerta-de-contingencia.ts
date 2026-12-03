import type { Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { correoDeAlerta, esperaDelAviso } from '../alertas/correo-de-alerta.js';
import type { AlertaPorAvisar, RepositoriosDeAvisos } from '../puertos/avisos-de-alertas.js';
import type { EnviadorDeCorreo } from '../puertos/enviador-de-correo.js';

/**
 * HU-06.04: avisa a soporte por correo una alerta de contingencia. Lee la alerta en la transacción de su empresa,
 * manda el correo fuera de toda transacción y guarda el resultado: avisada, o aplazada con espera exponencial.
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
    const guardada = await this.unidadDeTrabajo.ejecutar(contexto, ({ avisos }) => avisos.buscar(alerta.envioId, alerta.nivel));
    if (!guardada || guardada.avisada) return;

    const correo = correoDeAlerta({ ...alerta, empresaId: alerta.empresaId.valor }, guardada, this.destinatario);
    let salio = true;
    try {
      await this.enviador.enviar(correo);
    } catch {
      salio = false;
    }

    const ahora = this.reloj.ahora();
    await this.unidadDeTrabajo.ejecutar(contexto, async ({ avisos }) => {
      if (salio) {
        await avisos.marcarAvisada(alerta.envioId, alerta.nivel, ahora);
        return;
      }
      const intentos = guardada.intentosDeAviso + 1;
      await avisos.aplazar(alerta.envioId, alerta.nivel, intentos, new Date(ahora.getTime() + esperaDelAviso(intentos)));
    });
    if (!salio) throw new Error('El aviso de la alerta no salió; se reintenta más tarde');
  }
}
