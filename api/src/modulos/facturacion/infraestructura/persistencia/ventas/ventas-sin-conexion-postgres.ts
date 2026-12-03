import { desc, eq, sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type {
  SerieDeUnCelular,
  VentaSinConexionRecibida,
  VentasSinConexion,
} from '../../../aplicacion/puertos/ventas-sin-conexion.js';
import { numeroProvisional, type VentaSinConexion } from '../../../dominio/index.js';
import { ventasSinConexion } from './tabla-ventas-sin-conexion.js';
import { ventas } from './tablas-ventas.js';

// recibida_en no está en la tabla de Drizzle (conta_api no la puede escribir): se lee con SQL.
const RECIBIDA_EN = sql<Date>`${ventasSinConexion}.recibida_en`.mapWith((v: string | Date) => new Date(v));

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

  async series(): Promise<SerieDeUnCelular[]> {
    const filas = await this.ejecutor
      .select({
        dispositivo: ventasSinConexion.dispositivo,
        secuencias: sql<number[]>`array_agg(${ventasSinConexion.secuencia} ORDER BY ${ventasSinConexion.secuencia})`,
        ultimaLlegada: sql<string>`max(${ventasSinConexion}.recibida_en)`,
      })
      .from(ventasSinConexion)
      .groupBy(ventasSinConexion.dispositivo)
      .orderBy(ventasSinConexion.dispositivo);
    return filas.map((f) => ({ dispositivo: f.dispositivo, secuencias: f.secuencias.map(Number), ultimaLlegada: new Date(f.ultimaLlegada) }));
  }

  async recientes(limite: number): Promise<VentaSinConexionRecibida[]> {
    const filas = await this.ejecutor
      .select({
        ventaId: ventasSinConexion.ventaId,
        dispositivo: ventasSinConexion.dispositivo,
        secuencia: ventasSinConexion.secuencia,
        vendidaEn: ventasSinConexion.vendidaEn,
        recibidaEn: RECIBIDA_EN,
        prefijo: ventas.prefijo,
        consecutivo: ventas.consecutivo,
        total: ventas.total,
      })
      .from(ventasSinConexion)
      .innerJoin(ventas, eq(ventas.id, ventasSinConexion.ventaId))
      .orderBy(desc(RECIBIDA_EN), desc(ventasSinConexion.secuencia))
      .limit(limite);
    return filas.map((f) => ({
      ventaId: f.ventaId,
      provisional: numeroProvisional(f),
      numero: `${f.prefijo}${f.consecutivo}`,
      total: f.total,
      vendidaEn: f.vendidaEn,
      recibidaEn: f.recibidaEn,
    }));
  }
}
