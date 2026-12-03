import type { ContextoDeMiembro } from '../../../src/compartido/aplicacion/index.js';
import { IdUsuario } from '../../../src/compartido/dominio/index.js';
import { BaseDeDatos } from '../../../src/compartido/infraestructura/persistencia/base-de-datos.js';
import { ConsultarTrazabilidadSinConexion } from '../../../src/modulos/facturacion/aplicacion/consultas/consultar-trazabilidad-sin-conexion.js';
import { pedidoDeVenta, ventaSinConexion } from '../../../src/modulos/facturacion/dominio/index.js';
import { borrarEmpresaDePrueba, comoEmpresa, conexionDelDueno, enTransaccionDeshecha, errorDe, hayBase, hayDueno, nuevoId } from '../aislamiento/base-de-pruebas.js';
import { escenario, type Escenario, pedido } from './apoyo.js';
import { crearUsuario } from '../aislamiento/fabricas.js';

// HU-06.05 (ADR-0020) contra PostgreSQL real: 10 ventas hechas en modo avión llegan al volver la conexión y quedan
// con consecutivos fiscales seguidos, sin duplicados, enlazadas a su número provisional; la base defiende lo que
// dice el celular aunque la API se equivoque.

const LIMITE_MS = 60_000;
const DISPOSITIVO = 'A1B2C3D4';

/** Quién cobró, como lo diría identidad: aquí, los últimos 4 del id. */
const celulares = { de: (ids: readonly string[]) => Promise.resolve(new Map(ids.map((id) => [id, `*** ${id.slice(-4)}`]))) };

describe.skipIf(!hayBase || !hayDueno)('ventas sin conexión (integración)', { timeout: LIMITE_MS }, () => {
  let baseDeDatos: BaseDeDatos;
  const creadas: string[] = [];

  beforeAll(() => {
    baseDeDatos = new BaseDeDatos(process.env, 5);
  });
  afterAll(async () => {
    await baseDeDatos?.cerrar();
    const dueno = await conexionDelDueno();
    try {
      for (const id of creadas) await borrarEmpresaDePrueba(dueno, id);
    } finally {
      await dueno.end();
    }
  }, LIMITE_MS);

  async function nuevo(): Promise<Escenario> {
    const e = await escenario(baseDeDatos);
    creadas.push(e.empresaId);
    return e;
  }

  /** Otra persona que cobra en la misma empresa. */
  async function otroCajero(e: Escenario): Promise<ContextoDeMiembro> {
    const dueno = await conexionDelDueno();
    try {
      const usuarioId = await crearUsuario(dueno);
      await dueno.query(
        `INSERT INTO conta.membresias (id, empresa_id, usuario_id, rol, modo, aceptada_en) VALUES ($1, $2, $3, 'cajero', 'simple', now())`,
        [nuevoId(), e.empresaId, usuarioId],
      );
      return { ...e.miembro, usuarioId: IdUsuario.de(usuarioId) };
    } finally {
      await dueno.end();
    }
  }

  /** Una venta de la cola del celular: vendida hace `minutos` con el número provisional `secuencia`. */
  const desdeLaCola = (e: Escenario, secuencia: number, minutos = 60, id = nuevoId()) =>
    pedidoDeVenta({
      ...pedido(e.productos, { id }),
      sinConexion: ventaSinConexion({
        dispositivo: DISPOSITIVO,
        secuencia,
        vendidaEn: new Date(Date.now() - minutos * 60_000).toISOString(),
      }),
    });

  it('10 ventas en modo avión llegan en orden con consecutivos seguidos, hora de ahora y su número provisional', async () => {
    const e = await nuevo();
    const ids: string[] = [];
    for (let secuencia = 1; secuencia <= 10; secuencia++) {
      const p = desdeLaCola(e, secuencia, 120 - secuencia);
      ids.push(p.id);
      expect(await e.registrar.ejecutar(e.miembro, p)).toEqual({ ventaId: p.id, nueva: true });
    }
    const leidas = await Promise.all(ids.map((id) => e.consultar.ejecutar(e.miembro, id)));
    expect(leidas.map((l) => l.venta.datos.numero.consecutivo)).toEqual([...Array(10).keys()].map((i) => 990000000 + i));
    expect(leidas.map((l) => l.provisional)).toEqual([...Array(10).keys()].map((i) => `P-${DISPOSITIVO}-${String(i + 1).padStart(4, '0')}`));
    // La fecha de la factura es la de la emisión (FAD09e), no la que dijo el celular.
    for (const l of leidas) expect(Math.abs(l.venta.datos.emitidaEn.getTime() - Date.now())).toBeLessThan(5 * 60_000);
    const envios = await Promise.all(ids.map((id) => e.uow.ejecutar(e.miembro, ({ ventas }) => ventas.envioDe(id))));
    expect(envios.every((envio) => envio?.estado === 'pendiente')).toBe(true);
  });

  it('el reenvío de la misma venta no crea otra ni gasta número, aunque llegue varias veces a la vez', async () => {
    const e = await nuevo();
    const p = desdeLaCola(e, 1);
    const resultados = await Promise.all([1, 2, 3, 4].map(() => e.registrar.ejecutar(e.miembro, p)));
    expect(resultados.filter((r) => r.nueva)).toHaveLength(1);
    const siguiente = await e.registrar.ejecutar(e.miembro, desdeLaCola(e, 2));
    const { venta } = await e.consultar.ejecutar(e.miembro, siguiente.ventaId);
    expect(venta.datos.numero.consecutivo).toBe(990000001);
  });

  it('un provisional repetido de la misma serie no impide facturar: la venta se registra sin enlazarlo', async () => {
    const e = await nuevo();
    await e.registrar.ejecutar(e.miembro, desdeLaCola(e, 3));
    const repetida = await e.registrar.ejecutar(e.miembro, desdeLaCola(e, 3));
    const leida = await e.consultar.ejecutar(e.miembro, repetida.ventaId);
    expect(leida.venta.datos.numero.consecutivo).toBe(990000001);
    expect(leida.provisional).toBeNull();
  });

  it('A1: otra persona con el mismo celular y número no ocupa ni tapa la serie de quien cobró', async () => {
    const e = await nuevo();
    const intrusa = await otroCajero(e);
    await e.registrar.ejecutar(e.miembro, desdeLaCola(e, 1));
    await e.registrar.ejecutar(intrusa, desdeLaCola(e, 2));
    await e.registrar.ejecutar(intrusa, desdeLaCola(e, 999999));
    const legitima = await e.registrar.ejecutar(e.miembro, desdeLaCola(e, 2));
    expect((await e.consultar.ejecutar(e.miembro, legitima.ventaId)).provisional).toBe(`P-${DISPOSITIVO}-0002`);
    const { celulares: series } = await new ConsultarTrazabilidadSinConexion(e.uow, celulares).ejecutar({ ...e.miembro, rol: 'dueno' });
    const deQuienCobro = series.find((c) => c.persona.endsWith(e.miembro.usuarioId.valor.slice(-4)));
    expect(deQuienCobro).toMatchObject({ recibidas: 2, ultima: 2, faltan: [] });
    const deLaIntrusa = series.find((c) => c.persona.endsWith(intrusa.usuarioId.valor.slice(-4)));
    expect(deLaIntrusa).toMatchObject({ recibidas: 2, ultima: 999999, totalQueFalta: 999997 });
    expect(deLaIntrusa?.faltan.slice(0, 3)).toEqual([1, 3, 4]);
  });

  it('A1: nadie enlaza su provisional a una venta con señal que cobró otra persona', async () => {
    const e = await nuevo();
    const intrusa = await otroCajero(e);
    const conSenal = pedidoDeVenta(pedido(e.productos));
    await e.registrar.ejecutar(e.miembro, conSenal);
    await e.registrar.ejecutar(intrusa, pedidoDeVenta({ ...pedido(e.productos, { id: conSenal.id }), sinConexion: desdeLaCola(e, 1, 1).sinConexion }));
    expect((await e.consultar.ejecutar(e.miembro, conSenal.id)).provisional).toBeNull();
  });

  it('la base rechaza una hora del futuro, de hace más de 30 días o para una venta que no existe, y acepta la hora dudosa (NULL)', async () => {
    const e = await nuevo();
    const { ventaId } = await e.registrar.ejecutar(e.miembro, pedidoDeVenta(pedido(e.productos)));
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.empresaId);
      const insertar = (venta: string, vendidaEn: string | null) =>
        errorDe(
          cliente,
          `INSERT INTO conta.ventas_sin_conexion (empresa_id, venta_id, dispositivo, secuencia, vendida_en) VALUES ($1, $2, $3, 1, $4::timestamptz)`,
          [e.empresaId, venta, DISPOSITIVO, vendidaEn],
        );
      expect((await insertar(ventaId, new Date(Date.now() + 3_600_000).toISOString()))?.message).toMatch(/hora de la venta sin conexión/);
      expect((await insertar(ventaId, new Date(Date.now() - 31 * 86_400_000).toISOString()))?.message).toMatch(/hora de la venta sin conexión/);
      expect((await insertar(nuevoId(), new Date().toISOString()))?.message).toMatch(/no existe/);
      expect(await insertar(ventaId, null)).toBeNull();
    });
  });

  it('conta_api no edita ni borra lo que dijo el celular, ni escribe la hora de recibido', async () => {
    const e = await nuevo();
    const p = desdeLaCola(e, 5);
    await e.registrar.ejecutar(e.miembro, p);
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.empresaId);
      const editar = await errorDe(cliente, `UPDATE conta.ventas_sin_conexion SET secuencia = 99 WHERE venta_id = $1`, [p.id]);
      expect(editar?.message).toMatch(/permission denied/);
      const borrar = await errorDe(cliente, `DELETE FROM conta.ventas_sin_conexion WHERE venta_id = $1`, [p.id]);
      expect(borrar?.message).toMatch(/permission denied/);
      const recibida = await errorDe(
        cliente,
        `INSERT INTO conta.ventas_sin_conexion (empresa_id, venta_id, dispositivo, secuencia, vendida_en, recibida_en) VALUES ($1, $2, $3, 6, now(), now())`,
        [e.empresaId, p.id, DISPOSITIVO],
      );
      expect(recibida?.message).toMatch(/permission denied/);
      // A1: quién cobró lo pone la base desde la venta; la API no lo puede escribir.
      const usuario = await errorDe(
        cliente,
        `INSERT INTO conta.ventas_sin_conexion (empresa_id, venta_id, dispositivo, secuencia, vendida_en, usuario_id) VALUES ($1, $2, $3, 6, now(), $4)`,
        [e.empresaId, p.id, DISPOSITIVO, nuevoId()],
      );
      expect(usuario?.message).toMatch(/permission denied/);
    });
  });

  it('la trazabilidad enlaza cada recibo con su factura y muestra los saltos, sin ver otra empresa', async () => {
    const e = await nuevo();
    const otra = await nuevo();
    for (const secuencia of [1, 2, 4]) await e.registrar.ejecutar(e.miembro, desdeLaCola(e, secuencia, 30));
    await otra.registrar.ejecutar(otra.miembro, desdeLaCola(otra, 3));
    const trazabilidad = new ConsultarTrazabilidadSinConexion(e.uow, celulares);
    const { celulares: series, ventas } = await trazabilidad.ejecutar({ ...e.miembro, rol: 'dueno' });
    const persona = `*** ${e.miembro.usuarioId.valor.slice(-4)}`;
    expect(series).toEqual([
      expect.objectContaining({ dispositivo: DISPOSITIVO, persona, recibidas: 3, ultima: 4, faltan: [3], totalQueFalta: 1, fueraDeOrden: [] }),
    ]);
    expect(ventas.every((v) => v.persona === persona)).toBe(true);
    expect(ventas.map((v) => [v.provisional, v.numero])).toEqual([
      [`P-${DISPOSITIVO}-0004`, 'SETP990000002'],
      [`P-${DISPOSITIVO}-0002`, 'SETP990000001'],
      [`P-${DISPOSITIVO}-0001`, 'SETP990000000'],
    ]);
    for (const v of ventas) expect(v.recibidaEn.getTime()).toBeGreaterThan(v.vendidaEn?.getTime() ?? Infinity);
  });
});
