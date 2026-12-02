import { bigint, integer, numeric, pgSchema, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Tablas de las notas crédito y débito (HU-06.03) para consultar con Drizzle. Se crean en migraciones/0013_notas.sql.
// Dinero y cantidades: numeric en modo texto, nunca number (ADR-0005).

const conta = pgSchema('conta');
const dinero = (nombre: string) => numeric(nombre, { precision: 14, scale: 2, mode: 'string' }).notNull();
const cantidad = (nombre: string) => numeric(nombre, { precision: 13, scale: 6, mode: 'string' }).notNull();

export const notas = conta.table('notas', {
  empresaId: uuid('empresa_id').notNull(),
  id: uuid('id').notNull(),
  huella: text('huella').notNull(),
  ventaId: uuid('venta_id').notNull(),
  tipo: text('tipo').notNull(),
  concepto: text('concepto').notNull(),
  motivo: text('motivo').notNull(),
  prefijo: text('prefijo').notNull(),
  consecutivo: bigint('consecutivo', { mode: 'number' }).notNull(),
  emitidaEn: timestamp('emitida_en', { withTimezone: true }).notNull(),
  base: dinero('base'),
  iva: dinero('iva'),
  total: dinero('total'),
  creadaPor: uuid('creada_por').notNull(),
});

export const lineasDeNota = conta.table('lineas_de_nota', {
  empresaId: uuid('empresa_id').notNull(),
  notaId: uuid('nota_id').notNull(),
  orden: smallint('orden').notNull(),
  ordenDeVenta: smallint('orden_de_venta'),
  descripcion: text('descripcion').notNull(),
  codigo: text('codigo'),
  unidad: text('unidad').notNull(),
  cantidad: cantidad('cantidad'),
  cantidadDevuelta: cantidad('cantidad_devuelta'),
  tipoDeIva: text('tipo_de_iva').notNull(),
  tarifaIva: text('tarifa_iva'),
  base: dinero('base'),
  iva: dinero('iva'),
  total: dinero('total'),
});

export const emisionesDeNota = conta.table('emisiones_de_nota', {
  empresaId: uuid('empresa_id').notNull(),
  notaId: uuid('nota_id').notNull(),
  tipo: text('tipo').notNull(),
  envioId: uuid('envio_id').notNull(),
  tipoDelEnvio: text('tipo_del_envio').notNull(),
});

// conta_sistema.cola_emision_notas: ids, hora, intentos y el código de la última falla, sin RLS (ADR-0008).
export const colaEmisionNotas = pgSchema('conta_sistema').table('cola_emision_notas', {
  empresaId: uuid('empresa_id').notNull(),
  notaId: uuid('nota_id').notNull(),
  ejecutarEn: timestamp('ejecutar_en', { withTimezone: true }).notNull(),
  intentos: integer('intentos').notNull(),
  ultimaFalla: text('ultima_falla'),
});

export type FilaDeNota = typeof notas.$inferSelect;
export type FilaDeLineaDeNota = typeof lineasDeNota.$inferSelect;
