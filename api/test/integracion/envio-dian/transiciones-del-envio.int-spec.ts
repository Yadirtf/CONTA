import type pg from 'pg';
import { comoEmpresa, enTransaccionDeshecha, errorDe, hayBase } from '../aislamiento/base-de-pruebas.js';
import { xmlDeTipo } from '../aislamiento/fabricas.js';
import { BaseDeDatos } from '../../../src/compartido/infraestructura/persistencia/base-de-datos.js';
import { nuevaEmpresa } from './apoyo.js';

// HU-06.04: el hueco que dejó 0002 está cerrado. Con el rol de la API (conta_api), la base no deja escribir un
// estado que la DIAN no dio: cada intento de atajo se rechaza aunque el código de la API fallara.

const ACEPTAR = `UPDATE conta.envios_dian SET estado = 'aceptado', zip_key = 'zip', intentos = intentos + 1,
                   respuesta_valida = true, respuesta_codigo = '00', proximo_intento_en = NULL WHERE id = $1`;

function intentoAceptado(cliente: pg.Client, envioId: string, numero: number) {
  return cliente.query(
    `INSERT INTO conta.intentos_envio_dian (empresa_id, id, envio_id, numero, operacion, resultado, detalle, duracion_ms, ocurrido_en)
     VALUES (conta_sistema.empresa_actual(), gen_random_uuid(), $1, $2, 'GetStatusZip', 'aceptado', 'Código 00', 1, now())`,
    [envioId, numero],
  );
}

describe.skipIf(!hayBase)('transiciones del envío en la base (HU-06.04)', () => {
  let baseDeDatos: BaseDeDatos;
  beforeAll(() => {
    baseDeDatos = new BaseDeDatos(process.env, 2);
  });
  afterAll(async () => {
    await baseDeDatos?.cerrar();
  });

  async function conEnvio(prueba: (cliente: pg.Client, envioId: string) => Promise<void>) {
    const empresaId = (await nuevaEmpresa(baseDeDatos)).valor;
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, empresaId);
      await cliente.query('SET CONSTRAINTS conta.final_con_su_intento IMMEDIATE');
      const envioId = await crearEnvioDianComoApi(cliente, empresaId);
      await prueba(cliente, envioId);
    });
  }

  async function crearEnvioDianComoApi(cliente: pg.Client, empresaId: string): Promise<string> {
    const { rows } = await cliente.query<{ id: string }>(
      `INSERT INTO conta.envios_dian (empresa_id, id, cufe, numero, nit_emisor, anio, consecutivo, xml_firmado, estado, proximo_intento_en)
       VALUES ($1, gen_random_uuid(), $2, 'SETP990000001', '900373076', 2026, 1, $3, 'pendiente', now()) RETURNING id`,
      [empresaId, 'b'.repeat(96), xmlDeTipo('01')],
    );
    return rows[0]!.id;
  }

  it('no se puede marcar aceptado sin respuesta válida de la DIAN', async () => {
    await conEnvio(async (cliente, envioId) => {
      const solo = await errorDe(cliente, `UPDATE conta.envios_dian SET estado = 'aceptado' WHERE id = $1`, [envioId]);
      expect(solo?.message).toMatch(/Aceptado exige una respuesta válida/);
      const conOtroCodigo = await errorDe(
        cliente,
        `UPDATE conta.envios_dian SET estado = 'aceptado', zip_key = 'z', intentos = 1, respuesta_valida = true, respuesta_codigo = '99' WHERE id = $1`,
        [envioId],
      );
      expect(conOtroCodigo?.message).toMatch(/Aceptado exige/);
    });
  });

  it('aceptado exige el intento «aceptado» con el mismo número, que solo se inserta', async () => {
    await conEnvio(async (cliente, envioId) => {
      expect((await errorDe(cliente, ACEPTAR, [envioId]))?.message).toMatch(/no tiene el intento que respalda/);
      await intentoAceptado(cliente, envioId, 1);
      expect(await errorDe(cliente, ACEPTAR, [envioId])).toBeNull();
    });
  });

  it('un estado final no cambia más, ni vuelve a pendiente', async () => {
    await conEnvio(async (cliente, envioId) => {
      await intentoAceptado(cliente, envioId, 1);
      await cliente.query(ACEPTAR, [envioId]);
      for (const estado of ['rechazado', 'pendiente', 'en-validacion', 'fallido']) {
        const error = await errorDe(cliente, `UPDATE conta.envios_dian SET estado = $2, intentos = intentos + 1 WHERE id = $1`, [envioId, estado]);
        expect(error?.message, estado).toMatch(/ya terminó/);
      }
    });
  });

  it('los intentos no bajan ni saltan, el ZipKey no cambia y no se vuelve a pendiente', async () => {
    await conEnvio(async (cliente, envioId) => {
      await cliente.query(`UPDATE conta.envios_dian SET estado = 'en-validacion', zip_key = 'zip-1', intentos = 1 WHERE id = $1`, [envioId]);
      expect((await errorDe(cliente, `UPDATE conta.envios_dian SET intentos = 0 WHERE id = $1`, [envioId]))?.message).toMatch(/no bajan/);
      const desbordar = await errorDe(cliente, `UPDATE conta.envios_dian SET intentos = 2147483647 WHERE id = $1`, [envioId]);
      expect(desbordar?.message).toMatch(/suben de a uno/);
      expect((await errorDe(cliente, `UPDATE conta.envios_dian SET zip_key = 'otro' WHERE id = $1`, [envioId]))?.message).toMatch(/ZipKey/);
      expect((await errorDe(cliente, `UPDATE conta.envios_dian SET estado = 'pendiente' WHERE id = $1`, [envioId]))?.message).toMatch(
        /no vuelve a pendiente/,
      );
    });
  });

  it('fallido solo llega tras agotar el tiempo de reintentos, para no callar las alertas', async () => {
    await conEnvio(async (cliente, envioId) => {
      const error = await errorDe(cliente, `UPDATE conta.envios_dian SET estado = 'fallido', intentos = 1, proximo_intento_en = NULL WHERE id = $1`, [envioId]);
      expect(error?.message).toMatch(/Fallido solo tras agotar/);
    });
  });

  it('un envío abierto siempre tiene su próximo intento cerca y un ZipKey no vacío (hallazgos M1, B4, I1)', async () => {
    await conEnvio(async (cliente, envioId) => {
      const sinHora = await errorDe(cliente, `UPDATE conta.envios_dian SET proximo_intento_en = NULL WHERE id = $1`, [envioId]);
      expect(sinHora?.message).toMatch(/próximo intento/);
      const lejos = await errorDe(cliente, `UPDATE conta.envios_dian SET proximo_intento_en = 'infinity' WHERE id = $1`, [envioId]);
      expect(lejos?.message).toMatch(/próximo intento/);
      const vacio = await errorDe(cliente, `UPDATE conta.envios_dian SET estado = 'en-validacion', zip_key = ' ', intentos = 1 WHERE id = $1`, [envioId]);
      expect(vacio?.message).toMatch(/ZipKey no puede ir vacío/);
    });
  });

  it('la API no vacía ni aplaza la cola: solo saca el trabajo de un envío terminado (hallazgo M1)', async () => {
    await conEnvio(async (cliente, envioId) => {
      await cliente.query(`INSERT INTO conta_sistema.cola_envios_dian (empresa_id, envio_id, ejecutar_en) VALUES (conta_sistema.empresa_actual(), $1, now())`, [envioId]);
      await comoEmpresa(cliente, null);
      expect((await errorDe(cliente, 'DELETE FROM conta_sistema.cola_envios_dian', []))?.message).toMatch(/envío terminado/);
      expect((await errorDe(cliente, `UPDATE conta_sistema.cola_envios_dian SET ejecutar_en = 'infinity'`, []))?.message).toMatch(/2 horas/);
    });
  });

  it('un envío nace pendiente, sin respuesta, y la base pone su hora de creación', async () => {
    const empresaId = (await nuevaEmpresa(baseDeDatos)).valor;
    await enTransaccionDeshecha(async (cliente) => {
      await comoEmpresa(cliente, empresaId);
      const aceptado = await errorDe(
        cliente,
        `INSERT INTO conta.envios_dian (empresa_id, id, cufe, numero, nit_emisor, anio, consecutivo, xml_firmado, estado, respuesta_valida)
         VALUES ($1, gen_random_uuid(), $2, 'SETP1', '900373076', 2026, 1, $3, 'aceptado', true)`,
        [empresaId, 'c'.repeat(96), xmlDeTipo('01')],
      );
      expect(aceptado?.message).toMatch(/nace pendiente/);
      const creadoEn = await errorDe(
        cliente,
        `INSERT INTO conta.envios_dian (empresa_id, id, cufe, numero, nit_emisor, anio, consecutivo, xml_firmado, estado, creado_en)
         VALUES ($1, gen_random_uuid(), $2, 'SETP1', '900373076', 2026, 1, $3, 'pendiente', now() + interval '30 days')`,
        [empresaId, 'd'.repeat(96), xmlDeTipo('01')],
      );
      expect(creadoEn).toBeNull();
      const { rows } = await cliente.query<{ adelantado: boolean }>(
        `SELECT creado_en > now() + interval '1 day' AS adelantado FROM conta.envios_dian WHERE cufe = $1`,
        ['d'.repeat(96)],
      );
      expect(rows[0]?.adelantado).toBe(false);
    });
  });
});

