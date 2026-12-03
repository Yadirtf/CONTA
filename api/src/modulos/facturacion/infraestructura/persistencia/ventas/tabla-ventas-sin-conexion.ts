import { integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Números provisionales de las ventas hechas sin internet (HU-06.05). Se crea en migraciones/0015_ventas_sin_conexion.sql.
export const ventasSinConexion = pgSchema('conta').table('ventas_sin_conexion', {
  empresaId: uuid('empresa_id').notNull(),
  ventaId: uuid('venta_id').notNull(),
  dispositivo: text('dispositivo').notNull(),
  secuencia: integer('secuencia').notNull(),
  vendidaEn: timestamp('vendida_en', { withTimezone: true }),
  // usuario_id y recibida_en no se declaran: las pone la base (el disparador) y conta_api no las puede escribir (ni con
  // DEFAULT). Se leen con SQL.
});
