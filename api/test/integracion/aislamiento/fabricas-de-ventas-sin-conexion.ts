import type pg from 'pg';
import type { FabricaDeFilas } from './fabricas.js';
import { crearResolucion, insertarVenta } from './fabricas.js';

// Fábrica de la tabla de HU-06.05: el número provisional de una venta hecha sin internet. Necesita una venta que se
// esté emitiendo ahora (lo exige el disparador), que conta_api no puede crear sin resolución: se inserta como dueño.

async function ventaSinConexion(dueno: pg.Client, empresaId: string): Promise<string> {
  await dueno.query('INSERT INTO conta.empresas (id, razon_social) VALUES ($1, $2)', [empresaId, `Empresa ${empresaId}`]);
  const ventaId = await insertarVenta(dueno, empresaId, await crearResolucion(dueno, empresaId));
  await dueno.query(
    `INSERT INTO conta.ventas_sin_conexion (empresa_id, venta_id, dispositivo, secuencia, vendida_en)
     VALUES ($1, $2, 'A1B2C3D4', 1, now() - interval '1 hour')`,
    [empresaId, ventaId],
  );
  return ventaId;
}

export const FABRICAS_DE_VENTAS_SIN_CONEXION: Readonly<Record<string, FabricaDeFilas>> = {
  'conta.ventas_sin_conexion': {
    columnaEmpresa: 'empresa_id',
    columnaId: 'venta_id',
    empresaInmutable: true,
    delDueno: true,
    insertar: ventaSinConexion,
  },
};
