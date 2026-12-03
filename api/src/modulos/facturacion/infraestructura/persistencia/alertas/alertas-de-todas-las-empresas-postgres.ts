import { sql } from 'drizzle-orm';
import { IdEmpresa } from '../../../../../compartido/dominio/index.js';
import type { BaseDeDatos } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type {
  AlertaPorAvisar,
  AlertaReciente,
  ConsultaDeAlertasRecientes,
  FuenteDeAlertasPorAvisar,
} from '../../../aplicacion/puertos/avisos-de-alertas.js';
import { nivelDeAlertaValido } from './nivel-de-alerta-valido.js';

/**
 * Lee alertas de todas las empresas con las funciones de 0014, que solo entregan ids, nivel y horas y no escriben
 * nada (ADR-0019). Cada aviso se hace después en la transacción de su empresa, con RLS.
 */
export class AlertasDeTodasLasEmpresasPostgres implements FuenteDeAlertasPorAvisar, ConsultaDeAlertasRecientes {
  constructor(private readonly baseDeDatos: BaseDeDatos) {}

  async tomarVencidas(limite: number): Promise<AlertaPorAvisar[]> {
    const { rows } = await this.baseDeDatos
      .drizzle()
      .execute<{ empresa_id: string; envio_id: string; nivel: string }>(
        sql`SELECT empresa_id, envio_id, nivel FROM conta_sistema.alertas_por_avisar(${limite})`,
      );
    return rows.map((f) => ({ empresaId: IdEmpresa.de(f.empresa_id), envioId: f.envio_id, nivel: nivelDeAlertaValido(f.nivel) }));
  }

  async recientes(limite: number): Promise<AlertaReciente[]> {
    const { rows } = await this.baseDeDatos.drizzle().execute<{
      empresa_id: string;
      envio_id: string;
      nivel: string;
      vence_en: Date | string;
      creada_en: Date | string;
      avisada_en: Date | string | null;
      resuelta: boolean;
    }>(sql`SELECT * FROM conta_sistema.alertas_recientes(${limite})`);
    return rows.map((f) => ({
      empresaId: f.empresa_id,
      envioId: f.envio_id,
      nivel: nivelDeAlertaValido(f.nivel),
      venceEn: new Date(f.vence_en),
      creadaEn: new Date(f.creada_en),
      avisadaEn: f.avisada_en === null ? null : new Date(f.avisada_en),
      resuelta: f.resuelta,
    }));
  }
}
