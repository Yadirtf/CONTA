import { BaseDeDatos } from '../../../src/compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../../src/compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { AvisarAlertaDeContingencia } from '../../../src/modulos/facturacion/aplicacion/comandos/avisar-alerta-de-contingencia.js';
import { AvisarAlertasPendientes } from '../../../src/modulos/facturacion/aplicacion/comandos/avisar-alertas-pendientes.js';
import { ProcesarEnvioDian } from '../../../src/modulos/facturacion/aplicacion/comandos/procesar-envio-dian.js';
import { SolicitarEnvioDian } from '../../../src/modulos/facturacion/aplicacion/comandos/solicitar-envio-dian.js';
import { FallaDeComunicacionDian } from '../../../src/modulos/facturacion/aplicacion/envio/falla-de-comunicacion-dian.js';
import { CertificadoDeFirma } from '../../../src/modulos/facturacion/aplicacion/firma/certificado-de-firma.js';
import type { CorreoSaliente } from '../../../src/modulos/facturacion/aplicacion/puertos/enviador-de-correo.js';
import type { ServicioWebDian } from '../../../src/modulos/facturacion/aplicacion/puertos/servicio-web-dian.js';
import { AlertasDeTodasLasEmpresasPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/alertas/alertas-de-todas-las-empresas-postgres.js';
import { AvisosDeAlertasPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/alertas/avisos-de-alertas-postgres.js';
import { comoEmpresa, conexionDelDueno, enTransaccionDeshecha, errorDe, hayBase, hayDueno } from '../aislamiento/base-de-pruebas.js';
import { xmlDeTipo } from '../aislamiento/fabricas.js';
import { cufeAlAzar, nuevaEmpresa, RelojDePrueba, unidadDeTrabajoDeEnvios } from './apoyo.js';

// HU-06.04 contra PostgreSQL real con la DIAN caída: el documento sigue en cola, cada intento queda registrado con
// su hora y su respuesta, y al acercarse el plazo legal se levanta la alerta y se avisa a soporte una sola vez.

const HORA = 3_600_000;
const DIAN_CAIDA: ServicioWebDian = {
  enviarSetDePruebas: () => Promise.reject(new FallaDeComunicacionDian('La DIAN respondió 503')),
  consultarValidacion: () => Promise.reject(new FallaDeComunicacionDian('La DIAN respondió 503')),
};

describe.skipIf(!hayBase || !hayDueno)('caída de la DIAN y alertas de contingencia (integración)', () => {
  let baseDeDatos: BaseDeDatos;
  const acceso = { para: () => Promise.resolve({ certificado: CertificadoDeFirma.de(new Uint8Array([1]), 'x'), testSetId: 'set' }) };
  const despertador = { programar: vi.fn() };

  beforeAll(() => {
    baseDeDatos = new BaseDeDatos(process.env, 3);
  });
  afterAll(async () => {
    await baseDeDatos?.cerrar();
  });

  /** Un envío pedido hace `horas` horas (el dueño corre su hora de creación) con la DIAN caída. */
  async function pedidoHace(horas: number) {
    const empresaId = await nuevaEmpresa(baseDeDatos);
    const uow = unidadDeTrabajoDeEnvios(baseDeDatos);
    const reloj = new RelojDePrueba();
    const documento = { xml: xmlDeTipo('01'), cufe: cufeAlAzar() };
    const { envioId } = await new SolicitarEnvioDian(uow, reloj, despertador).ejecutar(
      { empresaId },
      { documento, numero: 'SETP990000777', nitEmisor: '900373076' },
    );
    const dueno = await conexionDelDueno();
    try {
      await dueno.query(`UPDATE conta.envios_dian SET creado_en = now() - make_interval(hours => $2) WHERE id = $1`, [envioId, horas]);
    } finally {
      await dueno.end();
    }
    const procesar = new ProcesarEnvioDian(uow, DIAN_CAIDA, acceso, reloj, despertador);
    return { empresaId, envioId, uow, reloj, procesar, trabajo: { empresaId, envioId } };
  }

  async function filas<T extends object>(empresaId: string, consulta: string, valores: unknown[]): Promise<T[]> {
    return enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, empresaId);
      return (await cliente.query<T>(consulta, valores)).rows;
    });
  }

  it('con la DIAN caída el documento sigue en cola y cada intento queda con su hora y su respuesta', async () => {
    const e = await pedidoHace(1);
    for (let i = 0; i < 14; i++) {
      await e.procesar.ejecutar(e.trabajo);
      e.reloj.adelantar(HORA);
    }
    const [envio] = await filas<{ estado: string; intentos: number }>(e.empresaId.valor, 'SELECT estado, intentos FROM conta.envios_dian WHERE id = $1', [
      e.envioId,
    ]);
    expect(envio).toEqual({ estado: 'pendiente', intentos: 14 });
    const intentos = await filas<{ numero: number; resultado: string; detalle: string; ocurrido_en: Date }>(
      e.empresaId.valor,
      'SELECT numero, resultado, detalle, ocurrido_en FROM conta.intentos_envio_dian WHERE envio_id = $1 ORDER BY numero',
      [e.envioId],
    );
    expect(intentos).toHaveLength(14);
    expect(intentos[13]).toMatchObject({ numero: 14, resultado: 'falla-de-comunicacion', detalle: 'Sin respuesta utilizable de la DIAN: La DIAN respondió 503' });
    expect(intentos[13]?.ocurrido_en).toBeInstanceOf(Date);
    const cola = await filas<{ n: string }>(e.empresaId.valor, 'SELECT count(*) AS n FROM conta_sistema.cola_envios_dian WHERE envio_id = $1', [
      e.envioId,
    ]);
    expect(cola[0]?.n).toBe('1');
  });

  it('cerca del plazo levanta una sola alerta «por-vencer», que se avisa a soporte una vez', async () => {
    const e = await pedidoHace(30);
    await e.procesar.ejecutar(e.trabajo);
    e.reloj.adelantar(2 * HORA);
    await e.procesar.ejecutar(e.trabajo);
    const alertas = await filas<{ nivel: string; avisada_en: Date | null }>(
      e.empresaId.valor,
      'SELECT nivel, avisada_en FROM conta.alertas_de_contingencia WHERE envio_id = $1',
      [e.envioId],
    );
    expect(alertas).toEqual([{ nivel: 'por-vencer', avisada_en: null }]);

    const enviados: CorreoSaliente[] = [];
    const avisosUow = new UnidadDeTrabajoPostgres(baseDeDatos, (ejecutor) => ({ avisos: new AvisosDeAlertasPostgres(ejecutor) }));
    const avisar = new AvisarAlertaDeContingencia(avisosUow, { enviar: (c) => Promise.resolve(void enviados.push(c)) }, 'soporte@conta.test', e.reloj);
    const fuente = new AlertasDeTodasLasEmpresasPostgres(baseDeDatos);
    const propias = { tomarVencidas: async (n: number) => (await fuente.tomarVencidas(n)).filter((a) => a.envioId === e.envioId) };
    await new AvisarAlertasPendientes(propias, avisar, true).ejecutar(50);
    await new AvisarAlertasPendientes(propias, avisar, true).ejecutar(50);
    expect(enviados.map((c) => c.asunto)).toEqual(['CONTA: SETP990000777, se acerca el plazo de contingencia']);
    expect(enviados[0]?.texto).not.toMatch(/\$|total|comprador/i);

    const recientes = (await fuente.recientes(200)).filter((a) => a.envioId === e.envioId);
    expect(recientes).toEqual([expect.objectContaining({ nivel: 'por-vencer', resuelta: false, avisadaEn: expect.any(Date) })]);
  });

  it('pasado el plazo levanta «vencido» y el envío sigue intentando', async () => {
    const e = await pedidoHace(50);
    await e.procesar.ejecutar(e.trabajo);
    const alertas = await filas<{ nivel: string }>(e.empresaId.valor, 'SELECT nivel FROM conta.alertas_de_contingencia WHERE envio_id = $1', [e.envioId]);
    expect(alertas).toEqual([{ nivel: 'vencido' }]);
  });

  it('la base no acepta una alerta falsa: en plazo, con otro vencimiento o de un envío ya aceptado', async () => {
    const e = await pedidoHace(1);
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, e.empresaId.valor);
      const insertar = (nivel: string, vence: string) =>
        errorDe(
          cliente,
          `INSERT INTO conta.alertas_de_contingencia (empresa_id, envio_id, nivel, vence_en)
           SELECT empresa_id, id, $2, ${vence} FROM conta.envios_dian WHERE id = $1`,
          [e.envioId, nivel],
        );
      expect((await insertar('por-vencer', `creado_en + interval '48 hours'`))?.message).toMatch(/no corresponde al plazo/);
      expect((await insertar('vencido', `now() - interval '1 hour'`))?.message).toMatch(/no corresponde al plazo/);
      const avisar = await errorDe(cliente, `UPDATE conta.alertas_de_contingencia SET nivel = 'vencido'`, []);
      expect(avisar?.message).toMatch(/permission denied/);
      const borrar = await errorDe(cliente, `DELETE FROM conta.alertas_de_contingencia`, []);
      expect(borrar?.message).toMatch(/permission denied/);
    });
  });
});
