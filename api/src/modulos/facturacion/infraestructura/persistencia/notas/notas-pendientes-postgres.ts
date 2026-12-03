import { sql } from 'drizzle-orm';
import { IdEmpresa } from '../../../../../compartido/dominio/index.js';
import type { BaseDeDatos } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { FuenteDeNotasPendientes, NotaPendiente } from '../../../aplicacion/puertos/cola-de-emision-de-notas.js';
import { RESERVA_MS } from '../trabajos-vencidos-postgres.js';

/** Toma las notas vencidas de todas las empresas y las reserva un rato (SKIP LOCKED). Solo lee ids de conta_sistema. */
export class NotasPendientesPostgres implements FuenteDeNotasPendientes {
  constructor(private readonly baseDeDatos: BaseDeDatos) {}

  async tomarVencidas(ahora: Date, limite: number): Promise<NotaPendiente[]> {
    const reserva = new Date(ahora.getTime() + RESERVA_MS);
    const resultado = await this.baseDeDatos.drizzle().execute<{ empresa_id: string; nota_id: string }>(sql`
      UPDATE conta_sistema.cola_emision_notas AS c
         SET ejecutar_en = ${reserva.toISOString()}::timestamptz
        FROM (SELECT empresa_id, nota_id FROM conta_sistema.cola_emision_notas
               WHERE ejecutar_en <= ${ahora.toISOString()}::timestamptz
               ORDER BY ejecutar_en
               LIMIT ${limite}
               FOR UPDATE SKIP LOCKED) AS vencidas
       WHERE c.empresa_id = vencidas.empresa_id AND c.nota_id = vencidas.nota_id
   RETURNING c.empresa_id, c.nota_id`);
    return resultado.rows.map((f) => ({ empresaId: IdEmpresa.de(f.empresa_id), notaId: f.nota_id }));
  }
}
