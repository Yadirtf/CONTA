import { sql } from 'drizzle-orm';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { AlertaDeContingencia, RegistroDeAlertas } from '../../../aplicacion/puertos/registro-de-alertas.js';
import { alertasDeContingencia } from './tabla-alertas.js';

/** En la transacción de la empresa: la empresa la pone la base y RLS la impone. La base valida que la alerta sea cierta. */
export class RegistroDeAlertasPostgres implements RegistroDeAlertas {
  constructor(private readonly ejecutor: Ejecutor) {}

  async levantar(alerta: AlertaDeContingencia): Promise<boolean> {
    const filas = await this.ejecutor
      .insert(alertasDeContingencia)
      .values({ empresaId: sql`conta_sistema.empresa_actual()`, ...alerta })
      .onConflictDoNothing()
      .returning({ envioId: alertasDeContingencia.envioId });
    return filas.length === 1;
  }
}
