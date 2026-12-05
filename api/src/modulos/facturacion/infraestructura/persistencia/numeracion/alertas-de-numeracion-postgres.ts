import { sql } from 'drizzle-orm';
import type { BaseDeDatos } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type {
  AlertaDeNumeracionReciente,
  AlertasDeNumeracion,
  AvisoDeNumeracion,
  ClaveDeAlertaDeNumeracion,
} from '../../../aplicacion/puertos/alertas-de-numeracion.js';
import { claseDeDocumento } from '../../../dominio/index.js';
import { nivelDeNumeracionValido } from './nivel-de-numeracion-valido.js';

type Fecha = Date | string;

/**
 * Las alertas de numeración de todas las empresas, solo por las funciones de 0016 (ADR-0021): conta_api no tiene
 * INSERT ni UPDATE sobre la tabla, así que todo lo que se escribe lo decide la base.
 */
export class AlertasDeNumeracionPostgres implements AlertasDeNumeracion {
  constructor(private readonly baseDeDatos: BaseDeDatos) {}

  async levantar(limite: number): Promise<number> {
    const { rows } = await this.baseDeDatos
      .drizzle()
      .execute<{ nuevas: number }>(sql`SELECT conta_sistema.levantar_alertas_de_numeracion(${limite}) AS nuevas`);
    return Number(rows[0]?.nuevas ?? 0);
  }

  async reservarAvisos(limite: number): Promise<AvisoDeNumeracion[]> {
    const { rows } = await this.baseDeDatos.drizzle().execute<{
      empresa_id: string;
      resolucion_id: string;
      nivel: string;
      clase: string;
      prefijo: string;
      numero: string;
      disponibles: string | number;
      vigente_hasta: string;
    }>(sql`SELECT empresa_id, resolucion_id, nivel, clase, prefijo, numero, disponibles, vigente_hasta::text AS vigente_hasta
          FROM conta_sistema.reservar_avisos_de_numeracion(${limite})`);
    return rows.map((f) => ({
      empresaId: f.empresa_id,
      resolucionId: f.resolucion_id,
      nivel: nivelDeNumeracionValido(f.nivel),
      clase: claseDeDocumento(f.clase),
      prefijo: f.prefijo,
      numeroDeResolucion: f.numero,
      disponibles: Number(f.disponibles),
      vigenteHasta: f.vigente_hasta,
    }));
  }

  async cerrarAvisos(avisos: readonly ClaveDeAlertaDeNumeracion[], salio: boolean): Promise<number> {
    if (avisos.length === 0) return 0;
    const empresas = arreglo(avisos.map((a) => a.empresaId));
    const resoluciones = arreglo(avisos.map((a) => a.resolucionId));
    const niveles = arreglo(avisos.map((a) => a.nivel));
    const { rows } = await this.baseDeDatos.drizzle().execute<{ cerradas: number }>(
      sql`SELECT conta_sistema.cerrar_avisos_de_numeracion(${empresas}::uuid[], ${resoluciones}::uuid[], ${niveles}::text[], ${salio}) AS cerradas`,
    );
    return Number(rows[0]?.cerradas ?? 0);
  }

  async recientes(limite: number): Promise<AlertaDeNumeracionReciente[]> {
    const { rows } = await this.baseDeDatos.drizzle().execute<{
      empresa_id: string;
      resolucion_id: string;
      nivel: string;
      clase: string;
      prefijo: string;
      disponibles: string | number;
      vigente_hasta: string;
      creada_en: Fecha;
      avisada_en: Fecha | null;
      resuelta: boolean;
    }>(sql`SELECT empresa_id, resolucion_id, nivel, clase, prefijo, disponibles, vigente_hasta::text AS vigente_hasta, creada_en,
                 avisada_en, resuelta
            FROM conta_sistema.alertas_de_numeracion_recientes(${limite})`);
    return rows.map((f) => ({
      empresaId: f.empresa_id,
      resolucionId: f.resolucion_id,
      nivel: nivelDeNumeracionValido(f.nivel),
      clase: claseDeDocumento(f.clase),
      prefijo: f.prefijo,
      disponibles: Number(f.disponibles),
      vigenteHasta: f.vigente_hasta,
      creadaEn: new Date(f.creada_en),
      avisadaEn: f.avisada_en === null ? null : new Date(f.avisada_en),
      resuelta: f.resuelta,
    }));
  }
}

/** ARRAY[$1, $2, ...]: cada valor va como parámetro, nunca pegado al SQL. */
function arreglo(valores: readonly string[]) {
  return sql`ARRAY[${sql.join(
    valores.map((v) => sql`${v}`),
    sql`, `,
  )}]`;
}
