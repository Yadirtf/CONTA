import type pg from 'pg';

/**
 * La DIAN de mentiras para las pruebas: el dueño de la base marca un envío aceptado como lo haría el procesador
 * (HU-06.04): con su intento «aceptado», respuesta válida 00 y ZipKey. Desde 0014 la base no acepta menos.
 */
export async function aceptarEnvio(dueno: pg.Client, envioId: string): Promise<void> {
  await dueno.query(
    `WITH e AS (SELECT empresa_id, id, intentos FROM conta.envios_dian WHERE id = $1),
          i AS (INSERT INTO conta.intentos_envio_dian
                  (empresa_id, id, envio_id, numero, operacion, resultado, detalle, duracion_ms, ocurrido_en)
                SELECT empresa_id, gen_random_uuid(), id, intentos + 1, 'GetStatusZip', 'aceptado', 'Código 00 (prueba)', 0, now()
                  FROM e)
     UPDATE conta.envios_dian
        SET estado = 'aceptado', zip_key = coalesce(zip_key, 'zip-de-prueba'), intentos = intentos + 1,
            respuesta_valida = true, respuesta_codigo = '00', proximo_intento_en = NULL
      WHERE id = $1`,
    [envioId],
  );
}

/** Igual, a partir de la venta cuya factura se acepta. */
export async function aceptarFacturaDeVenta(dueno: pg.Client, ventaId: string): Promise<void> {
  const { rows } = await dueno.query<{ envio_id: string }>('SELECT envio_id FROM conta.emisiones_de_venta WHERE venta_id = $1', [ventaId]);
  if (!rows[0]) throw new Error(`La venta ${ventaId} no tiene envío`);
  await aceptarEnvio(dueno, rows[0].envio_id);
}
