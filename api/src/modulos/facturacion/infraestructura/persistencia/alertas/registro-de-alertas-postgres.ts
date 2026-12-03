import { sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { AlertaDeContingencia, RegistroDeAlertas } from '../../../aplicacion/puertos/registro-de-alertas.js';

/**
 * En la transacción de la empresa (RLS). La alerta solo se inserta si el reloj de la base ya llegó a su nivel: así el
 * reloj de la API, unos milisegundos adelante, nunca choca con el disparador de 0014 ni deshace el intento (hallazgo B5).
 * El vencimiento lo pone la base desde la creación del envío.
 */
export class RegistroDeAlertasPostgres implements RegistroDeAlertas {
  constructor(private readonly ejecutor: Ejecutor) {}

  async levantar(alerta: AlertaDeContingencia): Promise<boolean> {
    const aviso = alerta.nivel === 'vencido' ? sql`interval '48 hours'` : sql`interval '24 hours'`;
    const { rows } = await this.ejecutor.execute<{ envio_id: string }>(sql`
      INSERT INTO conta.alertas_de_contingencia (empresa_id, envio_id, nivel, vence_en)
      SELECT e.empresa_id, e.id, ${alerta.nivel}, e.creado_en + interval '48 hours'
        FROM conta.envios_dian e
       WHERE e.id = ${alerta.envioId}::uuid
         AND e.estado NOT IN ('aceptado', 'rechazado')
         AND e.creado_en + ${aviso} <= now()
      ON CONFLICT DO NOTHING
      RETURNING envio_id`);
    return rows.length === 1;
  }
}
