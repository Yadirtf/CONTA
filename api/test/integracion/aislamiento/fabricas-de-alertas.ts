import type pg from 'pg';
import type { FabricaDeFilas } from './fabricas.js';
import { crearEnvioDian } from './fabricas.js';

/**
 * Un envío sin respuesta pedido hace 50 horas con su alerta «vencido» (HU-06.04). La base fija la hora de creación
 * al insertar; el dueño la corre hacia atrás para que la alerta sea cierta.
 */
export async function envioConAlertaVencida(dueno: pg.Client, empresaId: string): Promise<string> {
  const envioId = await crearEnvioDian(dueno, empresaId);
  await dueno.query(`UPDATE conta.envios_dian SET creado_en = now() - interval '50 hours' WHERE empresa_id = $1 AND id = $2`, [
    empresaId,
    envioId,
  ]);
  await dueno.query(
    `INSERT INTO conta.alertas_de_contingencia (empresa_id, envio_id, nivel, vence_en)
     SELECT empresa_id, id, 'vencido', creado_en + interval '48 hours' FROM conta.envios_dian WHERE empresa_id = $1 AND id = $2`,
    [empresaId, envioId],
  );
  return envioId;
}

export const FABRICAS_DE_ALERTAS: Readonly<Record<string, FabricaDeFilas>> = {
  'conta.alertas_de_contingencia': {
    columnaEmpresa: 'empresa_id',
    columnaId: 'envio_id',
    empresaInmutable: true,
    delDueno: true,
    insertar: envioConAlertaVencida,
  },
};
