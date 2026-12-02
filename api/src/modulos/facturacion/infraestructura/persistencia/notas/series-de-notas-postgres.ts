import { sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { SeriesDeNotas } from '../../../aplicacion/puertos/series-de-notas.js';
import type { TipoDeNota } from '../../../dominio/index.js';

/**
 * Series NC y ND de la empresa de la transacción. Un solo UPSERT: la primera nota crea la serie con el 1 tomado; las
 * demás suben de a uno. La fila queda bloqueada hasta el final de la transacción, así que dos notas nunca reciben el
 * mismo número y, si la nota no se guarda, el rollback lo devuelve (los disparadores de 0013 lo vigilan).
 */
export class SeriesDeNotasPostgres implements SeriesDeNotas {
  constructor(private readonly ejecutor: Ejecutor) {}

  async reservar(tipo: TipoDeNota): Promise<number> {
    const { rows } = await this.ejecutor.execute<{ tomado: string }>(sql`
      insert into conta.consecutivos_de_notas as s (empresa_id, tipo, siguiente)
      values (conta_sistema.empresa_actual(), ${tipo}, 2)
      on conflict (empresa_id, tipo) do update set siguiente = s.siguiente + 1
      returning s.siguiente - 1 as tomado`);
    const tomado = rows[0]?.tomado;
    if (tomado === undefined) throw new Error('La serie de notas no devolvió un número');
    return Number(tomado);
  }
}
