import { integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// HU-06.04: alertas del plazo de contingencia, para consultar con Drizzle. Se crea en migraciones/0014_cola_y_contingencia.sql.

const conta = pgSchema('conta');

export const alertasDeContingencia = conta.table('alertas_de_contingencia', {
  empresaId: uuid('empresa_id').notNull(),
  envioId: uuid('envio_id').notNull(),
  nivel: text('nivel').notNull(),
  venceEn: timestamp('vence_en', { withTimezone: true }).notNull(),
  creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
  avisadaEn: timestamp('avisada_en', { withTimezone: true }),
  intentosDeAviso: integer('intentos_de_aviso').notNull().default(0),
  proximoAvisoEn: timestamp('proximo_aviso_en', { withTimezone: true }).notNull().defaultNow(),
});
