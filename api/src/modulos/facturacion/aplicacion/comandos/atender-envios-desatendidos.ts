import type { Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { esEstadoFinal } from '../../dominio/index.js';
import { levantarAlertaSiToca } from '../envio/alerta-de-contingencia.js';
import type { Despertador } from '../puertos/cola-de-trabajos.js';
import type { EnvioDesatendido, FuenteDeEnviosDesatendidos } from '../puertos/envios-desatendidos.js';
import type { RepositoriosDeEnvio } from '../puertos/repositorios-de-envio.js';
import type { ResumenDelLote } from './procesar-trabajos-vencidos.js';

export const LOTE_DE_DESATENDIDOS = 20;

/**
 * HU-06.04, hallazgo M1: la alerta no puede depender solo de que el procesador avance el envío. Este paso revisa los
 * envíos abiertos de todas las empresas: levanta la alerta que les falte y vuelve a encolar los que perdieron su
 * trabajo, cada uno en la transacción de su empresa. Lo llaman el despertador y el endpoint interno.
 */
export class AtenderEnviosDesatendidos {
  constructor(
    private readonly fuente: FuenteDeEnviosDesatendidos,
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeEnvio>,
    private readonly reloj: Reloj,
    private readonly despertador: Despertador,
  ) {}

  async ejecutar(limite = LOTE_DE_DESATENDIDOS): Promise<ResumenDelLote> {
    const desatendidos = await this.fuente.tomar(limite);
    let conError = 0;
    let despertar = false;
    for (const desatendido of desatendidos) {
      try {
        despertar = (await this.atender(desatendido)) || despertar;
      } catch {
        conError += 1;
      }
    }
    if (despertar) this.despertador.programar(this.reloj.ahora());
    return { tomados: desatendidos.length, conError };
  }

  /** true si dejó trabajo para ya (un aviso o un envío de vuelta en la cola). */
  private atender({ empresaId, envioId, sinTrabajo }: EnvioDesatendido): Promise<boolean> {
    return this.unidadDeTrabajo.ejecutar({ empresaId }, async ({ envios, alertas, cola }) => {
      const envio = await envios.buscar(envioId);
      if (!envio || esEstadoFinal(envio.estado)) return false;
      const ahora = this.reloj.ahora();
      const nuevaAlerta = await levantarAlertaSiToca(envio, alertas, ahora);
      if (sinTrabajo) await cola.encolar({ empresaId, envioId }, ahora);
      return nuevaAlerta || sinTrabajo;
    });
  }
}
