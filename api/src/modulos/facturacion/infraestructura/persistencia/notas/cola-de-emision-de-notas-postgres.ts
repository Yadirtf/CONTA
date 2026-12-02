import { and, eq, sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { ColaDeEmisionDeNotas } from '../../../aplicacion/puertos/cola-de-emision-de-notas.js';
import type { FallasDeEmision } from '../../../aplicacion/puertos/cola-de-emisiones.js';
import { colaEmisionNotas } from './tablas-notas.js';

/**
 * Bandeja de emisión de las notas, en la transacción de la empresa: se confirma junto con la nota. La tabla no tiene
 * RLS (ADR-0008), así que cada consulta filtra por conta_sistema.empresa_actual() y no se toca la de otra empresa.
 */
export class ColaDeEmisionDeNotasPostgres implements ColaDeEmisionDeNotas {
  constructor(private readonly ejecutor: Ejecutor) {}

  async encolar(notaId: string, cuando: Date): Promise<void> {
    await this.ejecutor
      .insert(colaEmisionNotas)
      .values({ empresaId: sql`conta_sistema.empresa_actual()`, notaId, ejecutarEn: cuando, intentos: 0 })
      .onConflictDoNothing();
  }

  async completar(notaId: string): Promise<void> {
    await this.ejecutor.delete(colaEmisionNotas).where(deEstaEmpresa(notaId));
  }

  async registrarFalla(notaId: string, codigo: string): Promise<number> {
    const [fila] = await this.ejecutor
      .update(colaEmisionNotas)
      .set({ intentos: sql`${colaEmisionNotas.intentos} + 1`, ultimaFalla: codigo })
      .where(deEstaEmpresa(notaId))
      .returning({ intentos: colaEmisionNotas.intentos });
    return fila?.intentos ?? 0;
  }

  async reprogramar(notaId: string, cuando: Date): Promise<void> {
    await this.ejecutor.update(colaEmisionNotas).set({ ejecutarEn: cuando }).where(deEstaEmpresa(notaId));
  }

  async fallasDe(notaId: string): Promise<FallasDeEmision | null> {
    const [fila] = await this.ejecutor
      .select({ intentos: colaEmisionNotas.intentos, ultimaFalla: colaEmisionNotas.ultimaFalla })
      .from(colaEmisionNotas)
      .where(deEstaEmpresa(notaId))
      .limit(1);
    return fila ?? null;
  }
}

const deEstaEmpresa = (notaId: string) =>
  and(sql`${colaEmisionNotas.empresaId} = conta_sistema.empresa_actual()`, eq(colaEmisionNotas.notaId, notaId));
