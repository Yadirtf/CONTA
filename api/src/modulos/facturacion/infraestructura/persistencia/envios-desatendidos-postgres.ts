import { sql } from 'drizzle-orm';
import { IdEmpresa } from '../../../../compartido/dominio/index.js';
import type { BaseDeDatos } from '../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { EnvioDesatendido, FuenteDeEnviosDesatendidos } from '../../aplicacion/puertos/envios-desatendidos.js';

/** Con conta_sistema.envios_desatendidos (0014), que solo entrega ids y no escribe nada. */
export class EnviosDesatendidosPostgres implements FuenteDeEnviosDesatendidos {
  constructor(private readonly baseDeDatos: BaseDeDatos) {}

  async tomar(limite: number): Promise<EnvioDesatendido[]> {
    const { rows } = await this.baseDeDatos
      .drizzle()
      .execute<{ empresa_id: string; envio_id: string; sin_trabajo: boolean }>(
        sql`SELECT empresa_id, envio_id, sin_trabajo FROM conta_sistema.envios_desatendidos(${limite})`,
      );
    return rows.map((f) => ({ empresaId: IdEmpresa.de(f.empresa_id), envioId: f.envio_id, sinTrabajo: f.sin_trabajo }));
  }
}
