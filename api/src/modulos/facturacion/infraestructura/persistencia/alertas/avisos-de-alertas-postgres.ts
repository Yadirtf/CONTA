import { and, eq, isNull } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { AlertaGuardada, RepositorioDeAvisos } from '../../../aplicacion/puertos/avisos-de-alertas.js';
import type { NivelDeAlerta } from '../../../aplicacion/puertos/registro-de-alertas.js';
import { enviosDian } from '../tablas-envio-dian.js';
import { alertasDeContingencia as alertas } from './tabla-alertas.js';

/** El aviso de las alertas, en la transacción de la empresa (RLS). Solo cambia las columnas del aviso. */
export class AvisosDeAlertasPostgres implements RepositorioDeAvisos {
  constructor(private readonly ejecutor: Ejecutor) {}

  async buscar(envioId: string, nivel: NivelDeAlerta): Promise<AlertaGuardada | null> {
    const [fila] = await this.ejecutor
      .select({
        numeroDelDocumento: enviosDian.numero,
        venceEn: alertas.venceEn,
        avisadaEn: alertas.avisadaEn,
        intentosDeAviso: alertas.intentosDeAviso,
      })
      .from(alertas)
      .innerJoin(enviosDian, and(eq(enviosDian.empresaId, alertas.empresaId), eq(enviosDian.id, alertas.envioId)))
      .where(this.de(envioId, nivel))
      .limit(1);
    if (!fila) return null;
    const { avisadaEn, ...resto } = fila;
    return { ...resto, avisada: avisadaEn !== null };
  }

  async marcarAvisada(envioId: string, nivel: NivelDeAlerta, ahora: Date): Promise<boolean> {
    const filas = await this.ejecutor
      .update(alertas)
      .set({ avisadaEn: ahora })
      .where(and(this.de(envioId, nivel), isNull(alertas.avisadaEn)))
      .returning({ envioId: alertas.envioId });
    return filas.length === 1;
  }

  async aplazar(envioId: string, nivel: NivelDeAlerta, intentos: number, proximo: Date): Promise<void> {
    await this.ejecutor
      .update(alertas)
      .set({ intentosDeAviso: intentos, proximoAvisoEn: proximo })
      .where(and(this.de(envioId, nivel), isNull(alertas.avisadaEn)));
  }

  private de(envioId: string, nivel: NivelDeAlerta) {
    return and(eq(alertas.envioId, envioId), eq(alertas.nivel, nivel));
  }
}
