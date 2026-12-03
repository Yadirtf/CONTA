import type { UnidadDeTrabajo } from '../../../../src/compartido/aplicacion/index.js';
import { IdEmpresa } from '../../../../src/compartido/dominio/index.js';
import { correoDeAlerta, esperaDelAviso, MAXIMO_DE_INTENTOS_DE_AVISO, RESERVA_DEL_AVISO_MS } from '../../../../src/modulos/facturacion/aplicacion/alertas/correo-de-alerta.js';
import { AvisarAlertaDeContingencia } from '../../../../src/modulos/facturacion/aplicacion/comandos/avisar-alerta-de-contingencia.js';
import { AvisarAlertasPendientes } from '../../../../src/modulos/facturacion/aplicacion/comandos/avisar-alertas-pendientes.js';
import { ListarAlertasRecientes } from '../../../../src/modulos/facturacion/aplicacion/consultas/listar-alertas-recientes.js';
import { FallaDeCorreo } from '../../../../src/modulos/facturacion/aplicacion/correo/falla-de-correo.js';
import type { AlertaGuardada, RepositoriosDeAvisos } from '../../../../src/modulos/facturacion/aplicacion/puertos/avisos-de-alertas.js';
import type { CorreoSaliente } from '../../../../src/modulos/facturacion/aplicacion/puertos/enviador-de-correo.js';

// HU-06.04: aviso a soporte de las alertas de contingencia, con dobles en memoria.

const T0 = new Date('2026-12-03T15:00:00Z');
const empresaId = IdEmpresa.de('00000000-0000-4000-8000-000000000001');
const ALERTA = { empresaId, envioId: 'e1', nivel: 'por-vencer' as const };
const ALERTA_TEXTO = { empresaId: empresaId.valor, envioId: 'e1', nivel: 'por-vencer' as const };

function memoria(guardada: AlertaGuardada | null) {
  const estado = {
    guardada,
    reservadaHasta: null as Date | null,
    avisadaEn: null as Date | null,
    aplazada: null as { intentos: number; proximo: Date } | null,
  };
  const repositorios: RepositoriosDeAvisos = {
    avisos: {
      reservar: (_e, _n, hasta) => {
        estado.reservadaHasta = hasta;
        return Promise.resolve(estado.guardada);
      },
      marcarAvisada: (_e, _n, ahora) => Promise.resolve(Boolean((estado.avisadaEn = ahora))),
      aplazar: (_e, _n, intentos, proximo) => Promise.resolve(void (estado.aplazada = { intentos, proximo })),
    },
  };
  const uow: UnidadDeTrabajo<RepositoriosDeAvisos> = { ejecutar: (_c, trabajo) => trabajo(repositorios) };
  return { estado, uow };
}

const GUARDADA: AlertaGuardada = { numeroDelDocumento: 'SETP990000123', venceEn: new Date('2026-12-04T15:00:00Z'), intentosDeAviso: 0 };

describe('AvisarAlertaDeContingencia (HU-06.04)', () => {
  it('manda el correo a soporte con el número, la hora de Colombia y sin datos de negocio, y la marca avisada', async () => {
    const m = memoria(GUARDADA);
    const enviados: CorreoSaliente[] = [];
    const enviador = { enviar: (c: CorreoSaliente) => Promise.resolve(void enviados.push(c)) };
    await new AvisarAlertaDeContingencia(m.uow, enviador, 'soporte@conta.test', { ahora: () => T0 }).ejecutar(ALERTA);
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ para: 'soporte@conta.test', responderA: null, adjuntos: [] });
    expect(enviados[0]?.asunto).toBe('CONTA: SETP990000123, se acerca el plazo de contingencia');
    expect(enviados[0]?.texto).toContain('4 de diciembre de 2026, 10:00');
    expect(enviados[0]?.idempotencia).toBe(`alerta:${empresaId.valor}:e1:por-vencer`);
    expect(m.estado.avisadaEn).toEqual(T0);
    expect(m.estado.reservadaHasta).toEqual(new Date(T0.getTime() + RESERVA_DEL_AVISO_MS));
  });

  it('con el tope de intentos ya no los cuenta: sigue esperando 6 horas entre avisos (hallazgo B1)', async () => {
    const m = memoria({ ...GUARDADA, intentosDeAviso: MAXIMO_DE_INTENTOS_DE_AVISO });
    const falla = new FallaDeCorreo('correo.http-400', true);
    const avisar = new AvisarAlertaDeContingencia(m.uow, { enviar: () => Promise.reject(falla) }, 's@c.test', { ahora: () => T0 });
    await expect(avisar.ejecutar(ALERTA)).rejects.toBe(falla);
    expect(m.estado.aplazada).toEqual({ intentos: MAXIMO_DE_INTENTOS_DE_AVISO, proximo: new Date(T0.getTime() + 6 * 3_600_000) });
  });

  it('el número del documento no mete saltos de línea en el asunto (hallazgo I2)', () => {
    const correo = correoDeAlerta(ALERTA_TEXTO, { ...GUARDADA, numeroDelDocumento: 'SETP1\r\nBcc: x@y.z' }, 's@c.test');
    expect(correo.asunto).not.toMatch(/[\r\n]/);
    expect(correo.asunto).toContain('SETP1Bcc: x@y.z');
  });

  it('si el correo no sale, aplaza con espera exponencial y lo cuenta como error del lote', async () => {
    const m = memoria({ ...GUARDADA, intentosDeAviso: 2 });
    const enviador = { enviar: () => Promise.reject(new Error('503')) };
    const avisar = new AvisarAlertaDeContingencia(m.uow, enviador, 'soporte@conta.test', { ahora: () => T0 });
    await expect(avisar.ejecutar(ALERTA)).rejects.toThrow();
    expect(m.estado.aplazada).toEqual({ intentos: 3, proximo: new Date(T0.getTime() + esperaDelAviso(3)) });
    expect(m.estado.avisadaEn).toBeNull();
  });

  it('una alerta que no se pudo reservar (ya avisada, no le toca u otro la tomó) no manda nada', async () => {
    const enviador = { enviar: vi.fn() };
    await new AvisarAlertaDeContingencia(memoria(null).uow, enviador, 's@c.test', { ahora: () => T0 }).ejecutar(ALERTA);
    expect(enviador.enviar).not.toHaveBeenCalled();
  });

  it('el correo de «vencido» dice que pasó el plazo', () => {
    const correo = correoDeAlerta({ ...ALERTA_TEXTO, nivel: 'vencido' }, GUARDADA, 's@c.test');
    expect(correo.asunto).toContain('venció el plazo');
    expect(correo.texto).toContain('pasó el plazo legal');
  });

  it('las esperas del aviso crecen y tienen techo de 6 horas', () => {
    expect([1, 2, 3].map(esperaDelAviso)).toEqual([300_000, 600_000, 1_200_000]);
    expect(esperaDelAviso(40)).toBe(6 * 3_600_000);
  });
});

describe('AvisarAlertasPendientes (HU-06.04)', () => {
  it('sin destinatario o proveedor no toma nada; activo, sigue el lote aunque una falle y deja rastro sin datos', async () => {
    const fuente = { tomarVencidas: vi.fn(() => Promise.resolve([ALERTA, { ...ALERTA, envioId: 'e2' }])) };
    const avisar = {
      ejecutar: vi.fn((a: { envioId: string }) => (a.envioId === 'e1' ? Promise.reject(new FallaDeCorreo('correo.http-503', false)) : Promise.resolve())),
    };
    expect(await new AvisarAlertasPendientes(fuente, avisar, false).ejecutar()).toEqual({ tomados: 0, conError: 0 });
    expect(fuente.tomarVencidas).not.toHaveBeenCalled();
    const fallas: unknown[] = [];
    expect(await new AvisarAlertasPendientes(fuente, avisar, true, (f) => fallas.push(f)).ejecutar()).toEqual({ tomados: 2, conError: 1 });
    expect(fallas).toEqual([{ empresaId: empresaId.valor, envioId: 'e1', nivel: 'por-vencer', tipo: 'correo.http-503' }]);
  });
});

describe('ListarAlertasRecientes (HU-06.04)', () => {
  it('acota el límite entre 1 y 200', async () => {
    const consulta = { recientes: vi.fn((_limite: number) => Promise.resolve([])) };
    const listar = new ListarAlertasRecientes(consulta);
    await listar.ejecutar(0);
    await listar.ejecutar(999);
    await listar.ejecutar(1.5);
    expect(consulta.recientes.mock.calls.map((c) => c[0])).toEqual([1, 200, 50]);
  });
});
