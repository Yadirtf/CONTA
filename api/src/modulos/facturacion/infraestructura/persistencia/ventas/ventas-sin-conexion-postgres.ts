import { and, desc, eq, sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type {
  SerieDeUnCelular,
  VentaSinConexionRecibida,
  VentasSinConexion,
} from '../../../aplicacion/puertos/ventas-sin-conexion.js';
import { numeroProvisional, type VentaSinConexion } from '../../../dominio/index.js';
import { ventasSinConexion } from './tabla-ventas-sin-conexion.js';
import { ventas } from './tablas-ventas.js';

// usuario_id y recibida_en no están en la tabla de Drizzle (conta_api no las puede escribir): se leen con SQL.
const RECIBIDA_EN = sql<Date>`${ventasSinConexion}.recibida_en`.mapWith((v: string | Date) => new Date(v));
const USUARIO_ID = sql<string>`${ventasSinConexion}.usuario_id`.mapWith(String);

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

  async series(limite: number): Promise<SerieDeUnCelular[]> {
    const filas = await this.ejecutor
      .select({
        usuarioId: USUARIO_ID,
        dispositivo: ventasSinConexion.dispositivo,
        secuencias: sql<number[]>`array_agg(${ventasSinConexion.secuencia} ORDER BY ${RECIBIDA_EN}, ${ventasSinConexion.secuencia})`,
        ultimaLlegada: sql<string>`max(${RECIBIDA_EN})`,
      })
      .from(ventasSinConexion)
      .groupBy(USUARIO_ID, ventasSinConexion.dispositivo)
      .orderBy(sql`max(${RECIBIDA_EN}) DESC`, ventasSinConexion.dispositivo)
      .limit(limite);
    return filas.map((f) => ({
      usuarioId: f.usuarioId,
      dispositivo: f.dispositivo,
      secuencias: f.secuencias.map(Number),
      ultimaLlegada: new Date(f.ultimaLlegada),
    }));
  }

  async recientes(limite: number): Promise<VentaSinConexionRecibida[]> {
    const filas = await this.ejecutor
      .select({
        ventaId: ventasSinConexion.ventaId,
        usuarioId: USUARIO_ID,
        dispositivo: ventasSinConexion.dispositivo,
        secuencia: ventasSinConexion.secuencia,
        vendidaEn: ventasSinConexion.vendidaEn,
        recibidaEn: RECIBIDA_EN,
        prefijo: ventas.prefijo,
        consecutivo: ventas.consecutivo,
        total: ventas.total,
      })
      .from(ventasSinConexion)
      .innerJoin(ventas, and(eq(ventas.empresaId, ventasSinConexion.empresaId), eq(ventas.id, ventasSinConexion.ventaId)))
      .orderBy(desc(RECIBIDA_EN), desc(ventasSinConexion.secuencia))
      .limit(limite);
    return filas.map((f) => ({
      ventaId: f.ventaId,
      usuarioId: f.usuarioId,
      provisional: numeroProvisional(f),
      numero: `${f.prefijo}${f.consecutivo}`,
      total: f.total,
      vendidaEn: f.vendidaEn,
      recibidaEn: f.recibidaEn,
    }));
  }
}
