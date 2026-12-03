import pg from 'pg';
import { ErrorDominio } from '../../../src/compartido/dominio/index.js';
import { BaseDeDatos } from '../../../src/compartido/infraestructura/persistencia/base-de-datos.js';
import { pedidoDeNota } from '../../../src/modulos/facturacion/dominio/index.js';
import { borrarEmpresaDePrueba, comoEmpresa, conexionDelDueno, enTransaccionDeshecha, errorDe, hayBase, hayDueno, nuevoId } from '../aislamiento/base-de-pruebas.js';
import { escenarioDeNotas, type EscenarioDeNotas } from './apoyo.js';

// HU-06.03 de punta a punta contra PostgreSQL real: la nota corrige solo una factura aceptada, numera NC y ND sin
// huecos, nunca acredita más de lo vendido (ni con peticiones a la vez), no se edita ni se borra, y su documento
// firmado referencia el CUFE de la factura. La DIAN es de mentiras: nada sale de esta máquina.

const LIMITE_MS = 90_000;

const codigoDe = async (promesa: Promise<unknown>): Promise<string> => {
  try {
    await promesa;
    return 'ninguno';
  } catch (e) {
    return e instanceof ErrorDominio ? e.codigo : String(e);
  }
};

describe.skipIf(!hayBase || !hayDueno)('notas crédito y débito (integración)', { timeout: LIMITE_MS }, () => {
  let baseDeDatos: BaseDeDatos;
  let dueno: pg.Client;
  const creadas: string[] = [];

  beforeAll(async () => {
    baseDeDatos = new BaseDeDatos(process.env, 5);
    dueno = await conexionDelDueno();
  });
  afterAll(async () => {
    await baseDeDatos?.cerrar();
    try {
      for (const id of creadas) await borrarEmpresaDePrueba(dueno, id);
    } finally {
      await dueno.end();
    }
  }, LIMITE_MS);

  async function nuevo(): Promise<EscenarioDeNotas> {
    const e = await escenarioDeNotas(baseDeDatos, dueno);
    creadas.push(e.venta.empresaId);
    return e;
  }

  const devolver = (e: EscenarioDeNotas, ventaId: string, cantidad = '1', id = nuevoId()) =>
    e.registrar.ejecutar(
      e.duenio,
      pedidoDeNota({ id, ventaId, tipo: 'credito', concepto: 'devolucion', motivo: 'Devolvió una gaseosa', lineas: [{ orden: 1, cantidad }] }),
    );

  it('una devolución sobre la factura aceptada sale como NC1, firmada y en la cola de la DIAN como nota crédito', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    const { notaId, nueva } = await devolver(e, ventaId);
    expect(nueva).toBe(true);
    const { nota, estado } = await e.consultar.ejecutar(e.duenio, notaId);
    expect(nota.datos.numero.aTexto()).toBe('NC1');
    expect(nota.total.aTexto()).toBe('2500.00');
    expect(estado).toBe('pendiente');
    const { rows } = await dueno.query<{ tipo: string; xml: string; cufe: string }>(
      `SELECT e.tipo, e.xml_firmado AS xml, f.cufe FROM conta.emisiones_de_nota en
         JOIN conta.envios_dian e ON e.empresa_id = en.empresa_id AND e.id = en.envio_id
         JOIN conta.emisiones_de_venta ev ON ev.empresa_id = en.empresa_id AND ev.venta_id = $2
         JOIN conta.envios_dian f ON f.empresa_id = ev.empresa_id AND f.id = ev.envio_id
        WHERE en.empresa_id = $1 AND en.nota_id = $3`,
      [e.venta.empresaId, ventaId, notaId],
    );
    expect(rows[0]?.tipo).toBe('nota-credito');
    expect(rows[0]?.xml).toContain('<CreditNote xmlns=');
    expect(rows[0]?.xml).toContain(`schemeName="CUFE-SHA384">${rows[0]?.cufe}</cbc:UUID>`);
    expect(rows[0]?.xml).toContain('<ds:Signature');
    expect(await e.listar.ejecutar(e.duenio, ventaId)).toHaveLength(1);
  });

  it('no corrige una factura que la DIAN no ha aceptado y no gasta un número', async () => {
    const e = await nuevo();
    const ventaId = await e.vender(false);
    expect(await codigoDe(devolver(e, ventaId))).toBe('nota.factura-no-aceptada');
    const aceptada = await e.vender();
    expect((await e.consultar.ejecutar(e.duenio, (await devolver(e, aceptada)).notaId)).nota.datos.numero.aTexto()).toBe('NC1');
  });

  it('peticiones a la vez nunca acreditan más de lo vendido y numeran sin huecos', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    const resultados = await Promise.all(Array.from({ length: 6 }, () => codigoDe(devolver(e, ventaId))));
    expect(resultados.filter((r) => r === 'ninguno')).toHaveLength(3);
    expect(resultados.filter((r) => r === 'nota.cantidad-excede')).toHaveLength(3);
    const numeros = (await e.listar.ejecutar(e.duenio, ventaId)).map((r) => r.nota.datos.numero.consecutivo).sort();
    expect(numeros).toEqual([1, 2, 3]);
  });

  it('las series NC y ND son independientes; la nota débito suma un cargo nuevo', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    await devolver(e, ventaId);
    const { notaId } = await e.registrar.ejecutar(
      e.duenio,
      pedidoDeNota({
        id: nuevoId(),
        ventaId,
        tipo: 'debito',
        concepto: 'intereses',
        motivo: 'Intereses por pago tardío',
        lineas: [{ descripcion: 'Intereses de mora', valor: '5950', tipoDeIva: 'gravado', tarifaIva: '19' }],
      }),
    );
    const { nota } = await e.consultar.ejecutar(e.duenio, notaId);
    expect(nota.datos.numero.aTexto()).toBe('ND1');
    const { rows } = await dueno.query<{ tipo: string }>(
      `SELECT e.tipo FROM conta.emisiones_de_nota en JOIN conta.envios_dian e ON e.empresa_id = en.empresa_id AND e.id = en.envio_id
        WHERE en.empresa_id = $1 AND en.nota_id = $2`,
      [e.venta.empresaId, notaId],
    );
    expect(rows[0]?.tipo).toBe('nota-debito');
  });

  it('si la firma falla la nota queda guardada y el reparador la termina', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    e.venta.acceso.falla = true;
    const { notaId } = await devolver(e, ventaId);
    expect(await e.uow.ejecutar(e.duenio, ({ notas }) => notas.envioDe(notaId))).toBeNull();
    e.venta.acceso.falla = false;
    await dueno.query(`UPDATE conta_sistema.cola_emision_notas SET ejecutar_en = now() - interval '1 second' WHERE nota_id = $1`, [notaId]);
    // La base de CI guarda notas de corridas anteriores (conta_api no borra): el reparador toma lotes de todas las
    // empresas, así que puede necesitar más de una vuelta para llegar a esta.
    let envio = null;
    for (let vuelta = 0; vuelta < 10 && !envio; vuelta++) {
      await e.reparador.ejecutar();
      envio = await e.uow.ejecutar(e.duenio, ({ notas }) => notas.envioDe(notaId));
    }
    expect(envio?.estado).toBe('pendiente');
  }, 60_000);

  it('la API no puede editar ni borrar notas, líneas ni sus enlaces, ni saltar la serie', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    const { notaId } = await devolver(e, ventaId);
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.venta.empresaId);
      for (const consulta of [
        `UPDATE conta.notas SET motivo = 'Otro motivo' WHERE id = $1`,
        `DELETE FROM conta.notas WHERE id = $1`,
        `UPDATE conta.lineas_de_nota SET total = 1 WHERE nota_id = $1`,
        `DELETE FROM conta.lineas_de_nota WHERE nota_id = $1`,
        `DELETE FROM conta.emisiones_de_nota WHERE nota_id = $1`,
      ]) {
        expect((await errorDe(cliente, consulta, [notaId]))?.message).toMatch(/permission denied/);
      }
      expect((await errorDe(cliente, `UPDATE conta.consecutivos_de_notas SET siguiente = siguiente + 5 WHERE tipo = 'credito'`, []))?.message).toMatch(
        /solo sube de a uno/,
      );
    });
  });

  it('la base rechaza, aunque la API fallara, una nota que acredita más de lo vendido', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.venta.empresaId);
      const notaId = nuevoId();
      await cliente.query(`INSERT INTO conta.consecutivos_de_notas (empresa_id, tipo, siguiente) VALUES ($1, 'credito', 2)`, [e.venta.empresaId]);
      // El saldo se revisa al confirmar; aquí se adelanta a la sentencia para leer el error sin confirmar nada.
      await cliente.query('SET CONSTRAINTS conta.nota_cuadra, conta.linea_de_nota_cuadra IMMEDIATE');
      const error = await errorDe(
        cliente,
        `WITH n AS (
           INSERT INTO conta.notas (empresa_id, id, huella, venta_id, tipo, concepto, motivo, prefijo, consecutivo, emitida_en, base, iva, total, creada_por)
           VALUES ($1, $2, $3, $4, 'credito', 'devolucion', 'Devolución de más', 'NC', 1, now(), 4201.68, 798.32, 5000, $5) RETURNING id)
         INSERT INTO conta.lineas_de_nota (empresa_id, nota_id, orden, orden_de_venta, descripcion, unidad, cantidad, cantidad_devuelta, tipo_de_iva, tarifa_iva, base, iva, total)
         SELECT $1, id, 1, 1, 'Gaseosa', '94', 4, 4, 'gravado', '19', 4201.68, 798.32, 5000 FROM n`,
        [e.venta.empresaId, notaId, 'c'.repeat(64), ventaId, e.duenio.usuarioId.valor],
      );
      expect(error?.message).toMatch(/pasan de lo vendido/);
    });
  });

  it('otra empresa no ve las notas ni puede corregir la venta', async () => {
    const a = await nuevo();
    const b = await nuevo();
    const ventaId = await a.vender();
    const { notaId } = await devolver(a, ventaId);
    expect(await codigoDe(b.consultar.ejecutar(b.duenio, notaId))).toBe('nota.no-encontrada');
    expect(await codigoDe(b.listar.ejecutar(b.duenio, ventaId))).toBe('venta.no-encontrada');
    expect(await codigoDe(devolver(b, ventaId))).toBe('venta.no-encontrada');
  });

  it('la base rechaza, aunque la API fallara, cargos que pasan de la factura y una anulación con otras notas', async () => {
    const e = await nuevo();
    const ventaId = await e.vender();
    await devolver(e, ventaId);
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.venta.empresaId);
      const insertar = (tipo: string, concepto: string, prefijo: string, total: string, linea: string) => `WITH n AS (
           INSERT INTO conta.notas (empresa_id, id, huella, venta_id, tipo, concepto, motivo, prefijo, consecutivo, emitida_en, base, iva, total, creada_por)
           VALUES ($1, $2, $3, $4, '${tipo}', '${concepto}', 'Prueba de la base', '${prefijo}', $6, now(), ${total}, 0, ${total}, $5) RETURNING id)
         INSERT INTO conta.lineas_de_nota (empresa_id, nota_id, orden, orden_de_venta, descripcion, unidad, cantidad, cantidad_devuelta, tipo_de_iva, tarifa_iva, base, iva, total)
         SELECT $1, id, 1, ${linea}, 'Cargo', '94', 1, 0, 'excluido', NULL, ${total}, 0, ${total} FROM n`;
      const valores = (consecutivo: number) => [e.venta.empresaId, nuevoId(), 'c'.repeat(64), ventaId, e.duenio.usuarioId.valor, consecutivo];
      await cliente.query(`INSERT INTO conta.consecutivos_de_notas (empresa_id, tipo, siguiente) VALUES ($1, 'debito', 2)`, [e.venta.empresaId]);
      await cliente.query('SET CONSTRAINTS conta.nota_cuadra, conta.linea_de_nota_cuadra IMMEDIATE');
      // La venta vale $10.700: un cargo de $10.701 no cabe.
      expect((await errorDe(cliente, insertar('debito', 'intereses', 'ND', '10701', 'NULL'), valores(1)))?.message).toMatch(/no cabe en la factura/);
    });
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.venta.empresaId);
      await cliente.query(`UPDATE conta.consecutivos_de_notas SET siguiente = siguiente + 1 WHERE tipo = 'credito'`);
      await cliente.query('SET CONSTRAINTS conta.nota_cuadra, conta.linea_de_nota_cuadra IMMEDIATE');
      const error = await errorDe(
        cliente,
        `WITH n AS (
           INSERT INTO conta.notas (empresa_id, id, huella, venta_id, tipo, concepto, motivo, prefijo, consecutivo, emitida_en, base, iva, total, creada_por)
           VALUES ($1, $2, $3, $4, 'credito', 'anulacion', 'Anular todo', 'NC', 2, now(), 2689.08, 0, 2689.08, $5) RETURNING id)
         INSERT INTO conta.lineas_de_nota (empresa_id, nota_id, orden, orden_de_venta, descripcion, unidad, cantidad, cantidad_devuelta, tipo_de_iva, tarifa_iva, base, iva, total)
         SELECT $1, id, 1, 2, 'Arroz', '94', 1, 1, 'excluido', NULL, 2689.08, 0, 2689.08 FROM n`,
        [e.venta.empresaId, nuevoId(), 'c'.repeat(64), ventaId, e.duenio.usuarioId.valor],
      );
      expect(error?.message).toMatch(/sin otras notas/);
    });
  });
});

