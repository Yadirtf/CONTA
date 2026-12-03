import {
  EnvioDian,
  esperaTrasFalla,
  nivelDeContingencia,
  PLAZO_LEGAL_DE_CONTINGENCIA_MS,
  RespuestaDeLaDian,
  TIEMPO_MAXIMO_DE_REINTENTOS_MS,
  vencimientoDeContingencia,
} from '../../../../src/modulos/facturacion/dominio/index.js';

const CUFE = 'f'.repeat(96);
const T0 = new Date('2026-12-01T15:00:00Z');
const HORA = 3_600_000;
const en = (ms: number) => new Date(T0.getTime() + ms);

/** Simula la DIAN caída: falla en cada intento, a la hora que el envío pidió. Devuelve cuántas llamadas hizo. */
function caerHasta(envio: EnvioDian, limite: Date): number {
  let llamadas = 0;
  while (envio.proximoIntentoEn && envio.proximoIntentoEn <= limite) {
    envio.fallaDeComunicacion(envio.proximoIntentoEn);
    llamadas++;
  }
  return llamadas;
}

describe('HU-06.04: el envío aguanta una caída de la DIAN', () => {
  it('con la DIAN caída un día entero sigue en cola, con esperas que no pasan de una hora', () => {
    const envio = EnvioDian.solicitar('e1', CUFE, 'SETP1', T0);
    const llamadas = caerHasta(envio, en(24 * HORA));
    expect(envio.estado).toBe('pendiente');
    expect(llamadas).toBeGreaterThan(12);
    expect(llamadas).toBeLessThan(40);
    expect(envio.proximoIntentoEn!.getTime() - en(24 * HORA).getTime()).toBeLessThanOrEqual(esperaTrasFalla(99));
  });

  it('cuando la DIAN vuelve, el siguiente intento la alcanza y el envío sigue su curso', () => {
    const envio = EnvioDian.solicitar('e1', CUFE, 'SETP1', T0);
    caerHasta(envio, en(30 * HORA));
    envio.recibido('zip-1', envio.proximoIntentoEn!);
    envio.respondido(RespuestaDeLaDian.de({ valida: true, codigo: '00', descripcion: '', mensajes: [] }), en(31 * HORA));
    expect(envio.estado).toBe('aceptado');
  });

  it('la DIAN lenta validando no agota el envío: se sigue consultando', () => {
    const envio = EnvioDian.solicitar('e1', CUFE, 'SETP1', T0);
    envio.recibido('zip-1', T0);
    const enProceso = RespuestaDeLaDian.de({ valida: false, codigo: '', descripcion: 'En proceso', mensajes: [] });
    for (let i = 0; i < 40; i++) envio.respondido(enProceso, envio.proximoIntentoEn!);
    expect(envio.estado).toBe('en-validacion');
  });

  it('solo pasados 7 días sin respuesta queda fallido, para revisión humana', () => {
    const envio = EnvioDian.solicitar('e1', CUFE, 'SETP1', T0);
    caerHasta(envio, en(TIEMPO_MAXIMO_DE_REINTENTOS_MS - 2 * HORA));
    expect(envio.estado).toBe('pendiente');
    caerHasta(envio, en(TIEMPO_MAXIMO_DE_REINTENTOS_MS + HORA));
    expect(envio.estado).toBe('fallido');
    expect(envio.proximoIntentoEn).toBeNull();
  });
});

describe('HU-06.04: plazo legal de contingencia', () => {
  it('vence 48 horas después de la solicitud', () => {
    expect(vencimientoDeContingencia(T0)).toEqual(en(PLAZO_LEGAL_DE_CONTINGENCIA_MS));
  });

  it('avisa cuando quedan 24 horas o menos y marca vencido al pasar el plazo', () => {
    expect(nivelDeContingencia(T0, en(24 * HORA - 1))).toBe('en-plazo');
    expect(nivelDeContingencia(T0, en(24 * HORA))).toBe('por-vencer');
    expect(nivelDeContingencia(T0, en(48 * HORA - 1))).toBe('por-vencer');
    expect(nivelDeContingencia(T0, en(48 * HORA))).toBe('vencido');
  });

  it('un envío aceptado o rechazado ya no corre plazo; uno fallido sí', () => {
    const aceptado = EnvioDian.solicitar('e1', CUFE, 'SETP1', T0);
    aceptado.recibido('zip-1', T0);
    aceptado.respondido(RespuestaDeLaDian.de({ valida: true, codigo: '00', descripcion: '', mensajes: [] }), T0);
    expect(aceptado.contingencia(en(50 * HORA))).toBeNull();

    const caido = EnvioDian.solicitar('e2', CUFE, 'SETP2', T0);
    caerHasta(caido, en(TIEMPO_MAXIMO_DE_REINTENTOS_MS + HORA));
    expect(caido.contingencia(en(TIEMPO_MAXIMO_DE_REINTENTOS_MS + HORA))).toBe('vencido');
  });
});
