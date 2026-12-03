import { IdEmpresa, IdUsuario } from '../../../../src/compartido/dominio/index.js';
import type { ContextoDeMiembro } from '../../../../src/compartido/aplicacion/index.js';
import { RegistrarVenta } from '../../../../src/modulos/facturacion/aplicacion/comandos/registrar-venta.js';
import { ConsultarTrazabilidadSinConexion } from '../../../../src/modulos/facturacion/aplicacion/consultas/consultar-trazabilidad-sin-conexion.js';
import { ConsultarVenta } from '../../../../src/modulos/facturacion/aplicacion/consultas/consultar-venta.js';
import { pedidoDeVenta, ventaSinConexion } from '../../../../src/modulos/facturacion/dominio/index.js';
import { configuracionDePrueba as configuracionDian } from '../datos-de-prueba.js';
import { codigoDeAsync, PRODUCTO_GRAVADO } from './apoyo.js';
import { CatalogoEnMemoria, VentasEnMemoria } from './ventas-en-memoria.js';

// HU-06.05 (ADR-0020): una venta hecha sin internet entra por la misma puerta. El número fiscal y la hora son los de
// la API al recibirla; el número provisional del celular queda enlazado.

const cajero: ContextoDeMiembro = {
  empresaId: IdEmpresa.de('aaaaaaaa-0000-4000-8000-000000000001'),
  usuarioId: IdUsuario.de('bbbbbbbb-0000-4000-8000-000000000001'),
  rol: 'cajero',
  modo: 'simple',
};
const AHORA = new Date('2026-12-03T16:00:00Z');

let contador = 0;
const pedido = (secuencia: number | null, vendidaEn = '2026-12-03T10:00:00.000Z', id?: string) =>
  pedidoDeVenta({
    id: id ?? `dddddddd-0000-4000-8000-${String(++contador).padStart(12, '0')}`,
    lineas: [{ productoId: PRODUCTO_GRAVADO, cantidad: '1' }],
    compradorId: null,
    medioDePago: 'efectivo',
    sinConexion: secuencia === null ? null : ventaSinConexion({ dispositivo: 'A1B2C3D4', secuencia, vendidaEn }),
  });

function montar() {
  const ventas = new VentasEnMemoria();
  const configuracion = {
    para: () => Promise.resolve({ configuracion: configuracionDian(), nitDelFacturador: '900373076' }),
  };
  const emitir = { ejecutar: vi.fn(() => Promise.resolve()) };
  const registrar = new RegistrarVenta(ventas, new CatalogoEnMemoria(), configuracion, emitir, { ahora: () => AHORA }, { programar: vi.fn() });
  return { ventas, registrar, consultar: new ConsultarVenta(ventas) };
}

describe('RegistrarVenta sin conexión (HU-06.05)', () => {
  it('numera con el consecutivo de ahora y la hora de ahora, y enlaza el número provisional', async () => {
    const { ventas, registrar, consultar } = montar();
    const p = pedido(7);
    expect(await registrar.ejecutar(cajero, p)).toEqual({ ventaId: p.id, nueva: true });
    const venta = ventas.guardadas.get(p.id);
    expect(venta?.datos.numero.aTexto()).toBe('SETP990000000');
    // La hora del celular nunca es la de la factura: la DIAN exige emisión = firma (FAD09e).
    expect(venta?.datos.emitidaEn).toEqual(AHORA);
    expect((await consultar.ejecutar(cajero, p.id)).provisional).toBe('P-A1B2C3D4-0007');
  });

  it('las ventas guardadas en la cola reciben números seguidos, en el orden en que llegan', async () => {
    const { ventas, registrar } = montar();
    const pedidos = [pedido(1), pedido(2), pedido(3)];
    for (const p of pedidos) await registrar.ejecutar(cajero, p);
    expect(pedidos.map((p) => ventas.guardadas.get(p.id)?.datos.numero.aTexto())).toEqual([
      'SETP990000000',
      'SETP990000001',
      'SETP990000002',
    ]);
  });

  it('reenviar la misma venta desde la cola no crea otra ni gasta otro número', async () => {
    const { ventas, registrar } = montar();
    const p = pedido(4);
    await registrar.ejecutar(cajero, p);
    expect(await registrar.ejecutar(cajero, p)).toEqual({ ventaId: p.id, nueva: false });
    expect(ventas.guardadas.size).toBe(1);
    expect(ventas.siguiente).toBe(990000001);
  });

  it('si la venta con señal llegó y se perdió la respuesta, el reenvío desde la cola es la misma venta y queda enlazado', async () => {
    const { ventas, registrar, consultar } = montar();
    const conSenal = pedido(null);
    await registrar.ejecutar(cajero, conSenal);
    const desdeLaCola = pedido(5, '2026-12-03T15:59:00.000Z', conSenal.id);
    expect(await registrar.ejecutar(cajero, desdeLaCola)).toEqual({ ventaId: conSenal.id, nueva: false });
    expect(ventas.guardadas.size).toBe(1);
    expect((await consultar.ejecutar(cajero, conSenal.id)).provisional).toBe('P-A1B2C3D4-0005');
  });

  it('dos ventas con el mismo número provisional: la segunda se rechaza y devuelve su número fiscal', async () => {
    const { ventas, registrar } = montar();
    await registrar.ejecutar(cajero, pedido(9));
    expect(await codigoDeAsync(registrar.ejecutar(cajero, pedido(9)))).toBe('venta.provisional-en-uso');
    expect(ventas.siguiente).toBe(990000001);
  });

  it('rechaza una hora del futuro sin gastar número', async () => {
    const { ventas, registrar } = montar();
    expect(await codigoDeAsync(registrar.ejecutar(cajero, pedido(1, '2026-12-03T16:10:00.000Z')))).toBe('venta.hora-del-celular');
    expect(ventas.siguiente).toBe(990000000);
  });

  it('rechaza una venta sin conexión de hace más de 30 días', async () => {
    const { registrar } = montar();
    expect(await codigoDeAsync(registrar.ejecutar(cajero, pedido(1, '2026-10-01T10:00:00.000Z')))).toBe('venta.sin-conexion-vencida');
  });

  it('una venta con señal no tiene número provisional', async () => {
    const { registrar, consultar } = montar();
    const p = pedido(null);
    await registrar.ejecutar(cajero, p);
    expect((await consultar.ejecutar(cajero, p.id)).provisional).toBeNull();
  });

  it('la trazabilidad muestra la serie de cada celular con sus saltos, solo para dueño y contador', async () => {
    const { ventas, registrar } = montar();
    await registrar.ejecutar(cajero, pedido(1));
    await registrar.ejecutar(cajero, pedido(3));
    const trazabilidad = new ConsultarTrazabilidadSinConexion(ventas);
    const { celulares } = await trazabilidad.ejecutar({ ...cajero, rol: 'dueno' });
    expect(celulares).toEqual([expect.objectContaining({ dispositivo: 'A1B2C3D4', recibidas: 2, ultima: 3, faltan: [2] })]);
    expect(await codigoDeAsync(trazabilidad.ejecutar(cajero))).toBe('permiso.denegado');
  });
});
