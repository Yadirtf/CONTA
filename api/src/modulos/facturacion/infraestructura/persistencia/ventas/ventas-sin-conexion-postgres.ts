import { eq, sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { VentasSinConexion } from '../../../aplicacion/puertos/ventas-sin-conexion.js';
import { numeroProvisional, type VentaSinConexion } from '../../../dominio/index.js';
import { ventasSinConexion } from './tabla-ventas-sin-conexion.js';

/** Corre en la transacción de una empresa: RLS solo deja ver e insertar las suyas. empresa_id lo pone la base. */
export class VentasSinConexionPostgres implements VentasSinConexion {
  constructor(private readonly ejecutor: Ejecutor) {}

  async registrar(ventaId: string, venta: VentaSinConexion): Promise<boolean> {
    // Sin target: un choque con la llave del número provisional (u otra venta con el mismo enlace) no guarda nada.
    const insertadas = await this.ejecutor
      .insert(ventasSinConexion)
      .values({
        empresaId: sql`conta_sistema.empresa_actual()`,
        ventaId,
        dispositivo: venta.dispositivo,
        secuencia: venta.secuencia,
        vendidaEn: venta.vendidaEn,
      })
      .onConflictDoNothing()
      .returning({ ventaId: ventasSinConexion.ventaId });
    return insertadas.length === 1;
  }

  async provisionalDe(ventaId: string): Promise<string | null> {
    const [fila] = await this.ejecutor
      .select({ dispositivo: ventasSinConexion.dispositivo, secuencia: ventasSinConexion.secuencia })
      .from(ventasSinConexion)
      .where(eq(ventasSinConexion.ventaId, ventaId))
      .limit(1);
    return fila ? numeroProvisional(fila) : null;
  }
}
