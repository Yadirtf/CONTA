import { IdEmpresa } from '../../../../src/compartido/dominio/index.js';
import { EmitirNota } from '../../../../src/modulos/facturacion/aplicacion/comandos/emitir-nota.js';
import type { NotaElectronica } from '../../../../src/modulos/facturacion/dominio/index.js';
import { lineasDeCredito, type PedidoDeNota } from '../../../../src/modulos/facturacion/dominio/index.js';
import { configuracionDePrueba } from '../datos-de-prueba.js';
import { codigoDeAsync } from '../ventas/apoyo.js';
import { CUFE, NOTA_ID, notaCredito, pedido, ventaDePrueba } from './datos-de-notas.js';
import { NotasEnMemoria } from './notas-en-memoria.js';

// HU-06.03: EmitirNota arma la nota con la factura tal como la aceptó la DIAN, la firma y la encola como nota.

const contexto = { empresaId: IdEmpresa.de('aaaaaaaa-0000-4000-8000-000000000001') };

function montar(nit = '900373076') {
  const uow = new NotasEnMemoria();
  uow.guardadas.set(
    NOTA_ID,
    notaCredito(lineasDeCredito(ventaDePrueba().datos.lineas, pedido() as Extract<PedidoDeNota, { tipo: 'credito' }>, new Map())),
  );
  const generados: NotaElectronica[] = [];
  const generador = {
    generarNota: (nota: NotaElectronica) => {
      generados.push(nota);
      return { xml: '<CreditNote/>', cufe: 'c'.repeat(96) };
    },
  };
  const firmar = { ejecutar: vi.fn((d: { xml: string; cufe: string }) => d) };
  const solicitar = { ejecutar: vi.fn(() => Promise.resolve({ envioId: 'envio-1', estado: 'pendiente' as const, nuevo: true })) };
  const configuracion = { para: vi.fn(() => Promise.resolve({ configuracion: configuracionDePrueba(), nitDelFacturador: nit })) };
  const acceso = { para: vi.fn(() => Promise.resolve({ certificado: {} as never, credenciales: {} as never })) };
  const reloj = { ahora: () => new Date('2026-11-23T14:31:00Z') };
  const emitir = new EmitirNota(uow, configuracion, acceso as never, generador, firmar, solicitar, reloj);
  return { uow, generados, solicitar, configuracion, emitir };
}

describe('EmitirNota (HU-06.03)', () => {
  it('referencia la factura aceptada con su CUFE y la encola como nota crédito del software de factura', async () => {
    const { uow, generados, solicitar, configuracion, emitir } = montar();
    await emitir.ejecutar(contexto, NOTA_ID);
    expect(generados[0]?.referencia).toEqual({ numero: 'SETP990000010', cufe: CUFE, fecha: '2026-11-20' });
    expect(configuracion.para).toHaveBeenCalledWith(contexto, 'factura');
    expect(solicitar.ejecutar).toHaveBeenCalledWith(contexto, expect.objectContaining({ numero: 'NC1', clase: 'factura', tipo: 'nota-credito' }));
    expect(uow.envios.get(NOTA_ID)?.envioId).toBe('envio-1');
    expect(uow.completadas).toEqual([NOTA_ID]);
  });

  it('repetirla con el envío ya hecho solo completa la bandeja', async () => {
    const { uow, solicitar, emitir } = montar();
    await emitir.ejecutar(contexto, NOTA_ID);
    await emitir.ejecutar(contexto, NOTA_ID);
    expect(solicitar.ejecutar).toHaveBeenCalledTimes(1);
    expect(uow.completadas).toEqual([NOTA_ID, NOTA_ID]);
  });

  it('con otro facturador no firma y deja la falla con su código', async () => {
    const { uow, solicitar, emitir } = montar('800199436');
    expect(await codigoDeAsync(emitir.ejecutar(contexto, NOTA_ID))).toBe('facturacion.no-habilitada');
    expect(solicitar.ejecutar).not.toHaveBeenCalled();
    expect(uow.fallas).toEqual(['facturacion.no-habilitada']);
  });

  it('una nota que no existe en la empresa falla sin firmar nada', async () => {
    const { uow, emitir } = montar();
    expect(await codigoDeAsync(emitir.ejecutar(contexto, 'dddddddd-0000-4000-8000-000000000001'))).toBe('nota.no-encontrada');
    expect(uow.fallas).toEqual(['nota.no-encontrada']);
  });
});
