import type pg from 'pg';
import type { FabricaDeFilas } from './fabricas.js';
import { nuevoId } from './base-de-pruebas.js';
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
  'conta.alertas_de_numeracion': {
    columnaEmpresa: 'empresa_id',
    columnaId: 'resolucion_id',
    empresaInmutable: true,
    delDueno: true,
    insertar: resolucionConAlertaDeRango,
  },
};

/**
 * Una resolución a la que le quedan 6 de 100 números, con su alerta «por-agotarse» (HU-06.07). conta_api no escribe
 * la tabla: el dueño inserta y el disparador de 0016 comprueba que la alerta sea cierta.
 */
export async function resolucionConAlertaDeRango(dueno: pg.Client, empresaId: string): Promise<string> {
  const resolucionId = nuevoId();
  await dueno.query('INSERT INTO conta.empresas (id, razon_social) VALUES ($1, $2) ON CONFLICT DO NOTHING', [empresaId, `Empresa ${empresaId}`]);
  await dueno.query(
    `INSERT INTO conta.resoluciones_de_numeracion (empresa_id, id, numero, prefijo, desde, hasta, vigente_desde, vigente_hasta, siguiente)
     VALUES ($1, $2, '18760000001', $3, 1, 100, '2019-01-19', '2030-01-19', 95)`,
    [empresaId, resolucionId, `R${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`],
  );
  await dueno.query(
    `INSERT INTO conta.alertas_de_numeracion (empresa_id, resolucion_id, nivel, disponibles) VALUES ($1, $2, 'por-agotarse', 0)`,
    [empresaId, resolucionId],
  );
  return resolucionId;
}
