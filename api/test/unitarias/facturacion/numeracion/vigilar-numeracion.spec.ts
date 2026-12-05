import { VigilarNumeracion } from '../../../../src/modulos/facturacion/aplicacion/comandos/vigilar-numeracion.js';
import { ConsultarEstadoDeNumeracion, type RepositoriosDeNumeracion } from '../../../../src/modulos/facturacion/aplicacion/consultas/consultar-estado-de-numeracion.js';
import { ListarAlertasDeNumeracion } from '../../../../src/modulos/facturacion/aplicacion/consultas/listar-alertas-de-numeracion.js';
import { correoDeNumeracion } from '../../../../src/modulos/facturacion/aplicacion/numeracion/correo-de-numeracion.js';
import type { AlertasDeNumeracion, AvisoDeNumeracion, ClaveDeAlertaDeNumeracion } from '../../../../src/modulos/facturacion/aplicacion/puertos/alertas-de-numeracion.js';
import type { CorreoSaliente } from '../../../../src/modulos/facturacion/aplicacion/puertos/enviador-de-correo.js';
import type { ContextoDeMiembro, UnidadDeTrabajo } from '../../../../src/compartido/aplicacion/index.js';
import { IdEmpresa, IdUsuario } from '../../../../src/compartido/dominio/index.js';
import { ResolucionDeNumeracion } from '../../../../src/modulos/facturacion/dominio/index.js';

// HU-06.07: el detector de rangos y el aviso a soporte, con dobles en memoria.

const AVISO: AvisoDeNumeracion = {
  empresaId: '00000000-0000-4000-8000-000000000001',
  resolucionId: '00000000-0000-4000-8000-0000000000aa',
  nivel: 'por-agotarse',
  clase: 'factura',
  prefijo: 'SETP',
  numeroDeResolucion: '18760000001',
  disponibles: 38,
  vigenteHasta: '2027-06-30',
};

function alertasEnMemoria(avisos: AvisoDeNumeracion[]) {
  const cerradas: { avisos: readonly ClaveDeAlertaDeNumeracion[]; salio: boolean }[] = [];
  const alertas: AlertasDeNumeracion = {
    levantar: () => Promise.resolve(2),
    reservarAvisos: () => Promise.resolve(avisos),
    cerrarAvisos: (a, salio) => {
      cerradas.push({ avisos: a, salio });
      return Promise.resolve(salio ? a.length : 0);
    },
    recientes: (limite) => Promise.resolve(Array.from({ length: limite }, () => ({ ...AVISO, creadaEn: new Date(), avisadaEn: null, resuelta: false }))),
  };
  return { alertas, cerradas };
}

describe('VigilarNumeracion', () => {
  it('levanta y avisa todo en un solo correo; las marca avisadas', async () => {
    const { alertas, cerradas } = alertasEnMemoria([AVISO, { ...AVISO, nivel: 'agotada', disponibles: 0 }]);
    const enviados: CorreoSaliente[] = [];
    const resumen = await new VigilarNumeracion(alertas, { enviar: (c) => Promise.resolve(void enviados.push(c)) }, 'soporte@conta.test').ejecutar();
    expect(resumen).toEqual({ levantadas: 2, avisadas: 2, conError: 0 });
    expect(enviados).toHaveLength(1);
    expect(cerradas).toEqual([{ avisos: expect.any(Array), salio: true }]);
  });

  it('sin destinatario levanta las alertas pero no aparta ni avisa nada', async () => {
    const { alertas, cerradas } = alertasEnMemoria([AVISO]);
    const reservar = vi.spyOn(alertas, 'reservarAvisos');
    expect(await new VigilarNumeracion(alertas, { enviar: () => Promise.resolve() }, null).ejecutar()).toEqual({ levantadas: 2, avisadas: 0, conError: 0 });
    expect(reservar).not.toHaveBeenCalled();
    expect(cerradas).toEqual([]);
  });

  it('si el correo no sale, las devuelve con un intento más y deja rastro sin la dirección', async () => {
    const { alertas, cerradas } = alertasEnMemoria([AVISO]);
    const fallas: string[] = [];
    const enviador = { enviar: () => Promise.reject(new TypeError('soporte@conta.test rechazado')) };
    const resumen = await new VigilarNumeracion(alertas, enviador, 'soporte@conta.test', (t) => fallas.push(t)).ejecutar();
    expect(resumen).toEqual({ levantadas: 2, avisadas: 0, conError: 1 });
    expect(cerradas).toEqual([{ avisos: [AVISO], salio: false }]);
    expect(fallas).toEqual(['TypeError']);
  });
});

describe('correoDeNumeracion', () => {
  it('lleva solo ids, prefijo y números, y no deja que la base arme otro correo', () => {
    const correo = correoDeNumeracion([{ ...AVISO, prefijo: 'SE\nTP', numeroDeResolucion: '187\r\nBcc: x' }], 'soporte@conta.test');
    expect(correo.asunto).toBe('CONTA: 1 rango de numeración por atender');
    expect(correo.texto).toContain('prefijo SETP');
    expect(correo.texto).toContain('Quedaban 38 números; vigente hasta 2027-06-30');
    expect(correo.texto).not.toContain('\r');
    expect(correo.texto).not.toMatch(/Bcc: x\n/);
  });

  it('cuenta las que ya no tienen números y la llave no depende del orden', () => {
    const otra = { ...AVISO, resolucionId: '00000000-0000-4000-8000-0000000000bb', nivel: 'vencida' as const };
    const uno = correoDeNumeracion([AVISO, otra], 'a@b.co');
    expect(uno.asunto).toBe('CONTA: 2 rangos de numeración por atender (1 sin números)');
    expect(uno.idempotencia).toBe(correoDeNumeracion([otra, AVISO], 'a@b.co').idempotencia);
  });
});

describe('ListarAlertasDeNumeracion', () => {
  it('acota el límite entre 1 y 200', async () => {
    const { alertas } = alertasEnMemoria([]);
    const listar = new ListarAlertasDeNumeracion(alertas);
    expect(await listar.ejecutar(0)).toHaveLength(1);
    expect(await listar.ejecutar(5000)).toHaveLength(200);
  });
});

describe('ConsultarEstadoDeNumeracion', () => {
  const resolucion = ResolucionDeNumeracion.crear({ numero: '1', prefijo: 'SETP', desde: 1, hasta: 100, vigenteDesde: '2026-01-01', vigenteHasta: '2027-12-31' });
  const uow: UnidadDeTrabajo<RepositoriosDeNumeracion> = {
    ejecutar: (_c, trabajo) =>
      trabajo({ resoluciones: { listar: () => Promise.resolve([{ id: 'a', resolucion, siguiente: 90, conClaveTecnica: true }]), agregar: () => Promise.reject(new Error('no')) } }),
  };
  const reloj = { ahora: () => new Date('2026-12-05T15:00:00Z') };
  const miembro = (rol: ContextoDeMiembro['rol']) =>
    ({ empresaId: IdEmpresa.de('00000000-0000-4000-8000-000000000001'), usuarioId: IdUsuario.de('00000000-0000-4000-8000-000000000002'), rol, modo: 'simple' }) as ContextoDeMiembro;

  it('el dueño y el contador ven cuánto queda; el cajero no', async () => {
    const consultar = new ConsultarEstadoDeNumeracion(uow, reloj);
    expect(await consultar.ejecutar(miembro('dueno'))).toMatchObject([{ disponibles: 11, niveles: ['por-agotarse'], atender: true }]);
    await expect(consultar.ejecutar(miembro('contador'))).resolves.toHaveLength(1);
    await expect(consultar.ejecutar(miembro('cajero'))).rejects.toMatchObject({ codigo: 'permiso.denegado' });
  });
});
