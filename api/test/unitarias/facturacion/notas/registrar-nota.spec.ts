import type { ContextoDeMiembro } from '../../../../src/compartido/aplicacion/index.js';
import { IdEmpresa, IdUsuario } from '../../../../src/compartido/dominio/index.js';
import { limiteDeNotasPorFactura } from '../../../../src/modulos/facturacion/aplicacion/notas/errores-de-nota.js';
import { RegistrarNota } from '../../../../src/modulos/facturacion/aplicacion/comandos/registrar-nota.js';
import { Venta } from '../../../../src/modulos/facturacion/dominio/index.js';
import { configuracionDePrueba } from '../datos-de-prueba.js';
import { codigoDeAsync } from '../ventas/apoyo.js';
import { pedido, VENTA_ID } from './datos-de-notas.js';
import { NotasEnMemoria } from './notas-en-memoria.js';

// HU-06.03: reglas de RegistrarNota. Lo que depende de PostgreSQL (carreras, saldo en disparadores, RLS) está en la integración.

const miembro = (rol: ContextoDeMiembro['rol']): ContextoDeMiembro => ({
  empresaId: IdEmpresa.de('aaaaaaaa-0000-4000-8000-000000000001'),
  usuarioId: IdUsuario.de('55555555-5555-4555-8555-555555555555'),
  rol,
  modo: 'simple',
});
const duenio = miembro('dueno');

let contador = 0;
const nuevoId = () => `cccccccc-0000-4000-8000-${String(++contador).padStart(12, '0')}`;
const conId = (extra: Parameters<typeof pedido>[0] = {}) => {
  const p = pedido(extra);
  return { ...p, id: nuevoId() } as typeof p;
};

function montar(opciones: { nit?: string; configurada?: boolean; emitirFalla?: boolean } = {}) {
  const uow = new NotasEnMemoria();
  const configuracion = {
    para: () =>
      opciones.configurada === false
        ? Promise.reject(new Error('sin configurar'))
        : Promise.resolve({ configuracion: configuracionDePrueba(), nitDelFacturador: opciones.nit ?? '900373076' }),
  };
  const emitir = { ejecutar: vi.fn(() => (opciones.emitirFalla ? Promise.reject(new Error('firma')) : Promise.resolve())) };
  const despertador = { programar: vi.fn() };
  const reloj = { ahora: () => new Date('2026-11-23T14:30:00Z') };
  return { uow, emitir, despertador, registrar: new RegistrarNota(uow, configuracion, emitir, reloj, despertador) };
}

describe('RegistrarNota (HU-06.03)', () => {
  it('guarda la nota crédito con NC1, en fila tras la venta, la encola y la emite', async () => {
    const { uow, emitir, registrar } = montar();
    const p = conId();
    expect(await registrar.ejecutar(duenio, p)).toEqual({ notaId: p.id, nueva: true });
    const nota = uow.guardadas.get(p.id);
    expect(nota?.datos.numero.aTexto()).toBe('NC1');
    expect(nota?.total.aTexto()).toBe('2500.00');
    expect(uow.bloqueos).toEqual(['empresa', VENTA_ID]);
    expect(uow.encoladas).toEqual([p.id]);
    expect(emitir.ejecutar).toHaveBeenCalledWith(duenio, p.id);
  });

  it('el cajero no puede corregir ventas; el contador sí', async () => {
    const { uow, registrar } = montar();
    expect(await codigoDeAsync(registrar.ejecutar(miembro('cajero'), conId()))).toBe('permiso.denegado');
    expect(uow.guardadas.size).toBe(0);
    expect((await registrar.ejecutar(miembro('contador'), conId())).nueva).toBe(true);
  });

  it('las series NC y ND son independientes y la nota débito no toca el saldo', async () => {
    const { uow, registrar } = montar();
    await registrar.ejecutar(duenio, conId());
    const debito = conId({
      tipo: 'debito',
      concepto: 'intereses',
      lineas: [{ descripcion: 'Intereses de mora', valor: '11900', tipoDeIva: 'gravado', tarifaIva: '19' }],
    });
    await registrar.ejecutar(duenio, debito);
    expect(uow.guardadas.get(debito.id)?.datos.numero.aTexto()).toBe('ND1');
    await registrar.ejecutar(duenio, conId());
    expect(uow.siguiente).toEqual({ credito: 3, debito: 2 });
  });

  it('no pasa del saldo: tras devolver las 3 gaseosas, otra devolución se rechaza y no gasta número', async () => {
    const { uow, registrar } = montar();
    await registrar.ejecutar(duenio, conId({ lineas: [{ orden: 1, cantidad: '3' }] }));
    expect(await codigoDeAsync(registrar.ejecutar(duenio, conId()))).toBe('nota.cantidad-excede');
    expect(await codigoDeAsync(registrar.ejecutar(duenio, conId({ concepto: 'anulacion', lineas: [] })))).toBe('nota.factura-con-notas');
    expect(uow.siguiente.credito).toBe(2);
  });

  it('solo corrige facturas que la DIAN aceptó y que existen en la empresa', async () => {
    const pendiente = montar();
    pendiente.uow.factura = { ...pendiente.uow.factura!, estado: 'pendiente' };
    expect(await codigoDeAsync(pendiente.registrar.ejecutar(duenio, conId()))).toBe('nota.factura-no-aceptada');
    const sinFirmar = montar();
    sinFirmar.uow.factura = null;
    expect(await codigoDeAsync(sinFirmar.registrar.ejecutar(duenio, conId()))).toBe('nota.factura-no-aceptada');
    const otraEmpresa = montar();
    otraEmpresa.uow.venta = null;
    expect(await codigoDeAsync(otraEmpresa.registrar.ejecutar(duenio, conId()))).toBe('venta.no-encontrada');
  });

  it('no corrige un tiquete POS', async () => {
    const { uow, registrar } = montar();
    uow.venta = Venta.guardada({ ...uow.venta!.datos, clase: 'pos' });
    expect(await codigoDeAsync(registrar.ejecutar(duenio, conId()))).toBe('nota.solo-facturas');
  });

  it('sin configuración DIAN o con otro facturador no gasta un número', async () => {
    for (const m of [montar({ configurada: false }), montar({ nit: '800199436' })]) {
      expect(await codigoDeAsync(m.registrar.ejecutar(duenio, conId()))).toBe('facturacion.no-habilitada');
      expect(m.uow.siguiente.credito).toBe(1);
    }
  });

  it('respeta los topes del día de la empresa y de la persona', async () => {
    const empresa = montar();
    empresa.uow.notasDelDia = 300;
    expect(await codigoDeAsync(empresa.registrar.ejecutar(duenio, conId()))).toBe('nota.limite-diario');
    const persona = montar();
    persona.uow.cupoAgotado = true;
    expect(await codigoDeAsync(persona.registrar.ejecutar(duenio, conId()))).toBe('nota.limite-diario');
    expect(persona.uow.siguiente.credito).toBe(1);
  });

  it('si la emisión falla la nota sigue guardada y se programa el reparador', async () => {
    const { uow, despertador, registrar } = montar({ emitirFalla: true });
    const p = conId();
    expect((await registrar.ejecutar(duenio, p)).nueva).toBe(true);
    expect(uow.guardadas.has(p.id)).toBe(true);
    expect(despertador.programar).toHaveBeenCalledWith(new Date('2026-11-23T14:31:00Z'));
  });

  it('un reintento del mismo pedido no crea otra nota; otro pedido con el mismo id se rechaza', async () => {
    const { uow, emitir, registrar } = montar();
    const p = conId();
    await registrar.ejecutar(duenio, p);
    expect(await registrar.ejecutar(duenio, p)).toEqual({ notaId: p.id, nueva: false });
    expect(uow.siguiente.credito).toBe(2);
    expect(emitir.ejecutar).toHaveBeenCalledTimes(1);
    expect(await codigoDeAsync(registrar.ejecutar(duenio, { ...p, motivo: 'Otro motivo distinto' }))).toBe('nota.id-en-uso');
  });

  it('la nota débito no pasa del total de la factura ni cae sobre una factura devuelta entera (hallazgo M1)', async () => {
    const cargo = (valor: string) => conId({ tipo: 'debito', concepto: 'intereses', lineas: [{ descripcion: 'Intereses', valor, tipoDeIva: 'excluido', tarifaIva: null }] });
    const { uow, registrar } = montar();
    expect(await codigoDeAsync(registrar.ejecutar(duenio, cargo('1000000000')))).toBe('nota.debito-excede');
    await registrar.ejecutar(duenio, cargo('13900')); // la factura vale $13.900
    expect(await codigoDeAsync(registrar.ejecutar(duenio, cargo('0.01')))).toBe('nota.debito-excede');
    expect(uow.siguiente.debito).toBe(2);
    const anulada = montar();
    await anulada.registrar.ejecutar(duenio, conId({ concepto: 'anulacion', lineas: [] }));
    expect(await codigoDeAsync(anulada.registrar.ejecutar(duenio, cargo('100')))).toBe('nota.factura-anulada');
  });

  it('no anula una factura que ya tiene una nota débito, y el tope de 50 dice la verdad (M1 y B4)', async () => {
    const { registrar } = montar();
    await registrar.ejecutar(duenio, conId({ tipo: 'debito', concepto: 'gastos', lineas: [{ descripcion: 'Envío', valor: '100', tipoDeIva: 'excluido', tarifaIva: null }] }));
    expect(await codigoDeAsync(registrar.ejecutar(duenio, conId({ concepto: 'anulacion', lineas: [] })))).toBe('nota.factura-con-notas');
    expect(limiteDeNotasPorFactura().message).not.toMatch(/anúlala/);
  });
});

