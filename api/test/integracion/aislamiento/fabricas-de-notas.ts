import type pg from 'pg';
import { ventaAceptada } from './fabricas-de-correos.js';
import type { FabricaDeFilas } from './fabricas.js';
import { crearUsuario } from './fabricas.js';
import { nuevoId } from './base-de-pruebas.js';

// Fábricas de las tablas de HU-06.03. Una nota solo corrige una factura que la DIAN aceptó, y la aceptación la
// escribe el envío: se insertan como dueño. La nota devuelve la única gaseosa de la venta (lo vendido, ni más).

const CUFE_DE_LA_FACTURA = 'a'.repeat(96);

/** Una nota crédito NC1 sobre una venta aceptada de la empresa, con su serie y su línea. Devuelve la nota. */
export async function notaCredito(dueno: pg.Client, empresaId: string): Promise<{ notaId: string; ventaId: string }> {
  const { ventaId } = await ventaAceptada(dueno, empresaId);
  const notaId = nuevoId();
  await dueno.query(`INSERT INTO conta.consecutivos_de_notas (empresa_id, tipo, siguiente) VALUES ($1, 'credito', 2)`, [empresaId]);
  await dueno.query(
    `INSERT INTO conta.notas (empresa_id, id, huella, venta_id, tipo, concepto, motivo, prefijo, consecutivo, emitida_en,
       base, iva, total, creada_por)
     VALUES ($1, $2, $3, $4, 'credito', 'devolucion', 'Devolvió la gaseosa', 'NC', 1, now(), 2100.84, 399.16, 2500, $5)`,
    [empresaId, notaId, 'c'.repeat(64), ventaId, await crearUsuario(dueno)],
  );
  await dueno.query(
    `INSERT INTO conta.lineas_de_nota (empresa_id, nota_id, orden, orden_de_venta, descripcion, unidad, cantidad,
       cantidad_devuelta, tipo_de_iva, tarifa_iva, base, iva, total)
     VALUES ($1, $2, 1, 1, 'Gaseosa', '94', 1, 1, 'gravado', '19', 2100.84, 399.16, 2500)`,
    [empresaId, notaId],
  );
  return { notaId, ventaId };
}

/** El mínimo XML de una nota crédito que la base acepta como envío: su número y el CUFE de la factura. */
export const xmlDeNotaCredito = (numero: string, cufe = CUFE_DE_LA_FACTURA): string =>
  '<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2" ' +
  'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" ' +
  'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">' +
  `<cbc:ID>${numero}</cbc:ID><cbc:CreditNoteTypeCode>91</cbc:CreditNoteTypeCode>` +
  `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>SETP990000000</cbc:ID><cbc:UUID>${cufe}</cbc:UUID>` +
  '</cac:InvoiceDocumentReference></cac:BillingReference></CreditNote>';

const comun = { columnaEmpresa: 'empresa_id', empresaInmutable: true, delDueno: true } as const;

export const FABRICAS_DE_NOTAS: Readonly<Record<string, FabricaDeFilas>> = {
  'conta.notas': { ...comun, columnaId: 'id', insertar: async (dueno, empresaId) => (await notaCredito(dueno, empresaId)).notaId },
  'conta.lineas_de_nota': { ...comun, columnaId: 'nota_id', insertar: async (dueno, empresaId) => (await notaCredito(dueno, empresaId)).notaId },
  'conta.consecutivos_de_notas': {
    ...comun,
    columnaId: 'tipo',
    // La serie se identifica por su tipo: la de crédito de cada empresa de prueba.
    insertar: async (dueno, empresaId) => {
      await notaCredito(dueno, empresaId);
      return 'credito';
    },
  },
  'conta.emisiones_de_nota': {
    ...comun,
    columnaId: 'nota_id',
    async insertar(dueno, empresaId) {
      const { notaId } = await notaCredito(dueno, empresaId);
      const envioId = nuevoId();
      await dueno.query(
        `INSERT INTO conta.envios_dian (empresa_id, id, cufe, numero, nit_emisor, anio, consecutivo, xml_firmado, estado, tipo)
         VALUES ($1, $2, $3, 'NC1', '900373076', 2026, 2, $4, 'pendiente', 'nota-credito')`,
        [empresaId, envioId, 'd'.repeat(96), xmlDeNotaCredito('NC1')],
      );
      await dueno.query(
        `INSERT INTO conta.emisiones_de_nota (empresa_id, nota_id, tipo, envio_id, tipo_del_envio) VALUES ($1, $2, 'credito', $3, 'nota-credito')`,
        [empresaId, notaId, envioId],
      );
      return notaId;
    },
  },
};
