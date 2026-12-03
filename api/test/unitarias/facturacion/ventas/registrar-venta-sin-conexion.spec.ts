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
const otroCajero: ContextoDeMiembro = { ...cajero, usuarioId: IdUsuario.de('bbbbbbbb-0000-4000-8000-000000000002') };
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
  ventas.ultimoDelRango = 990000099;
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

  it('un provisional repetido de la misma serie no impide facturar: la venta se registra sin enlazarlo', async () => {
    const { ventas, registrar, consultar } = montar();
    await registrar.ejecutar(cajero, pedido(9));
    const repetida = pedido(9);
    expect(await registrar.ejecutar(cajero, repetida)).toEqual({ ventaId: repetida.id, nueva: true });
    expect(ventas.guardadas.size).toBe(2);
    expect((await consultar.ejecutar(cajero, repetida.id)).provisional).toBeNull();
  });

  it('A1: otra persona que usa el mismo celular y número no ocupa el recibo de quien cobró', async () => {
    const { registrar, consultar } = montar();
    const intrusa = pedido(4);
    await registrar.ejecutar(otroCajero, intrusa);
    const legitima = pedido(4);
    expect(await registrar.ejecutar(cajero, legitima)).toEqual({ ventaId: legitima.id, nueva: true });
    expect((await consultar.ejecutar(cajero, legitima.id)).provisional).toBe('P-A1B2C3D4-0004');
  });

  it('A1: nadie enlaza su provisional a una venta que cobró otra persona', async () => {
    const { registrar, consultar } = montar();
    const conSenal = pedido(null);
    await registrar.ejecutar(cajero, conSenal);
    await registrar.ejecutar(otroCajero, pedido(1, '2026-12-03T15:59:00.000Z', conSenal.id));
    expect((await consultar.ejecutar(cajero, conSenal.id)).provisional).toBeNull();
  });

  it('M2: una hora del celular imposible no impide facturar: se guarda como dudosa (sin hora)', async () => {
    const { ventas, registrar } = montar();
    for (const hora of ['2026-12-03T16:10:00.000Z', '2026-10-01T10:00:00.000Z', '1970-01-01T00:00:00.000Z']) {
      await registrar.ejecutar(cajero, pedido(++contador));
      const p = pedido(++contador, hora);
      expect(await registrar.ejecutar(cajero, p)).toEqual({ ventaId: p.id, nueva: true });
      expect(ventas.provisionales.get(p.id)?.vendidaEn).toBeNull();
    }
    expect(ventas.guardadas.size).toBe(6);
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
    await registrar.ejecutar(cajero, pedido(2));
    await registrar.ejecutar(otroCajero, pedido(1));
    const celularesDe = vi.fn((ids: readonly string[]) =>
      Promise.resolve(new Map(ids.filter((id) => id === cajero.usuarioId.valor).map((id) => [id, '+57 300 *** 4567']))),
    );
    const trazabilidad = new ConsultarTrazabilidadSinConexion(ventas, { de: celularesDe });
    const { celulares } = await trazabilidad.ejecutar({ ...cajero, rol: 'dueno' });
    // M1: cada persona tiene su serie y se sabe quién cobró; la 2, que llegó después de la 3, sale fuera de orden.
    expect(celulares).toEqual([
      expect.objectContaining({ dispositivo: 'A1B2C3D4', persona: '+57 300 *** 4567', recibidas: 3, faltan: [], fueraDeOrden: [2] }),
      expect.objectContaining({ dispositivo: 'A1B2C3D4', persona: 'Persona retirada', recibidas: 1, faltan: [] }),
    ]);
    expect(await codigoDeAsync(trazabilidad.ejecutar(cajero))).toBe('permiso.denegado');
  });
});
