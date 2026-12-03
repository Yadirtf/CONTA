import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { AlertaGuardada, RepositorioDeAvisos } from '../../../aplicacion/puertos/avisos-de-alertas.js';
import type { NivelDeAlerta } from '../../../aplicacion/puertos/registro-de-alertas.js';
import { enviosDian } from '../tablas-envio-dian.js';
import { alertasDeContingencia as alertas } from './tabla-alertas.js';

/** El aviso de las alertas, en la transacción de la empresa (RLS). Solo cambia las columnas del aviso. */
export class AvisosDeAlertasPostgres implements RepositorioDeAvisos {
  constructor(private readonly ejecutor: Ejecutor) {}

  async reservar(envioId: string, nivel: NivelDeAlerta, hasta: Date): Promise<AlertaGuardada | null> {
    const [tomada] = await this.ejecutor
      .update(alertas)
      .set({ proximoAvisoEn: hasta })
      .where(and(this.de(envioId, nivel), isNull(alertas.avisadaEn), lte(alertas.proximoAvisoEn, sql`now()`)))
      .returning({ venceEn: alertas.venceEn, intentosDeAviso: alertas.intentosDeAviso });
    if (!tomada) return null;
    const [envio] = await this.ejecutor.select({ numero: enviosDian.numero }).from(enviosDian).where(eq(enviosDian.id, envioId)).limit(1);
    return envio ? { ...tomada, numeroDelDocumento: envio.numero } : null;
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
