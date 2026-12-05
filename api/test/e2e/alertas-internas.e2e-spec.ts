import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configurarApp } from '../../src/configurar-app.js';
import { conFilaDelDueno, hayBase, hayDueno, nuevoId } from '../integracion/aislamiento/base-de-pruebas.js';
import { envioConAlertaVencida, resolucionConAlertaDeRango } from '../integracion/aislamiento/fabricas-de-alertas.js';

// HU-06.04: las alertas de contingencia para soporte, por el endpoint interno con el token de los trabajos internos.

const TOKEN = 'token-de-pruebas-de-alertas-0123456789abcdef';
const CAMPOS = ['avisadaEn', 'creadaEn', 'empresaId', 'envioId', 'nivel', 'resuelta', 'venceEn'];

describe.skipIf(!hayBase || !hayDueno)('GET /interno/alertas (e2e)', () => {
  let app: INestApplication;
  const antes = process.env['TOKEN_TRABAJOS_INTERNOS'];

  beforeAll(async () => {
    process.env['TOKEN_TRABAJOS_INTERNOS'] = TOKEN;
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (antes === undefined) delete process.env['TOKEN_TRABAJOS_INTERNOS'];
    else process.env['TOKEN_TRABAJOS_INTERNOS'] = antes;
  });

  it('sin token o con otro token responde 401', async () => {
    await request(app.getHttpServer()).get('/interno/alertas').expect(401);
    await request(app.getHttpServer()).get('/interno/alertas').set('Authorization', `Bearer ${TOKEN}x`).expect(401);
    await request(app.getHttpServer()).get('/interno/alertas').set('Authorization', TOKEN).expect(401);
  });

  it('con el token lista la alerta con ids, nivel y horas, sin datos de negocio ni caché', async () => {
    const empresaId = nuevoId();
    await conFilaDelDueno((dueno) => envioConAlertaVencida(dueno, empresaId), empresaId, async (envioId) => {
      const respuesta = await request(app.getHttpServer())
        .get('/interno/alertas?limite=200')
        .set('Authorization', `Bearer ${TOKEN}`)
        .expect(200);
      expect(respuesta.headers['cache-control']).toBe('no-store');
      const alerta = (respuesta.body as { alertas: Record<string, unknown>[] }).alertas.find((a) => a['envioId'] === envioId);
      expect(alerta).toMatchObject({ empresaId, nivel: 'vencido', resuelta: false, avisadaEn: null });
      expect(Object.keys(alerta ?? {}).sort()).toEqual(CAMPOS);
    });
  });

  it('un límite raro no rompe nada: se usa el de siempre', async () => {
    for (const limite of ['abc', '-1', '1e9', '99999', "1;DROP TABLE x"]) {
      await request(app.getHttpServer())
        .get('/interno/alertas')
        .query({ limite })
        .set('Authorization', `Bearer ${TOKEN}`)
        .expect(200);
    }
  });

  it('el procesamiento interno también avisa las alertas', async () => {
    const respuesta = await request(app.getHttpServer())
      .post('/interno/trabajos/procesar')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);
    expect(respuesta.body).toMatchObject({ avisos: { tomados: expect.any(Number), conError: expect.any(Number) } });
  });

  it('HU-06.07: el procesamiento levanta las alertas de rango y soporte las ve en «rangos», sin datos del negocio', async () => {
    const respuesta = await request(app.getHttpServer())
      .post('/interno/trabajos/procesar')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);
    expect(respuesta.body).toMatchObject({ numeracion: { levantadas: expect.any(Number), avisadas: 0, conError: 0 } });
    const empresaId = nuevoId();
    await conFilaDelDueno((dueno) => resolucionConAlertaDeRango(dueno, empresaId), empresaId, async (resolucionId) => {
      const { body } = await request(app.getHttpServer()).get('/interno/alertas?limite=200').set('Authorization', `Bearer ${TOKEN}`).expect(200);
      const rango = (body as { rangos: Record<string, unknown>[] }).rangos.find((a) => a['resolucionId'] === resolucionId);
      expect(rango).toMatchObject({ empresaId, nivel: 'por-agotarse', clase: 'factura', disponibles: 6, resuelta: false, avisadaEn: null });
      expect(Object.keys(rango ?? {}).sort()).toEqual([
        'avisadaEn', 'clase', 'creadaEn', 'disponibles', 'empresaId', 'nivel', 'prefijo', 'resolucionId', 'resuelta', 'vigenteHasta',
      ]);
    });
  });
});
