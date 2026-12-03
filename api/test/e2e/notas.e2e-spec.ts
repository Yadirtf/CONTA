import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CertificadoDeFirma } from '../../src/modulos/facturacion/aplicacion/firma/certificado-de-firma.js';
import { DESPERTADOR } from '../../src/modulos/facturacion/aplicacion/puertos/cola-de-trabajos.js';
import { PROVEEDOR_DE_ACCESO_DIAN } from '../../src/modulos/facturacion/aplicacion/puertos/proveedor-de-acceso-dian.js';
import { PROVEEDOR_DE_CONFIGURACION_DIAN } from '../../src/modulos/facturacion/aplicacion/puertos/proveedor-de-configuracion-dian.js';
import { conexionDelDueno, hayBase, hayDueno } from '../integracion/aislamiento/base-de-pruebas.js';
import { crearDatosFiscales, crearResolucion } from '../integracion/aislamiento/fabricas.js';
import { configuracionDePrueba } from '../integracion/ventas/apoyo.js';
import { CONTRASENA_DE_PRUEBA, juegoDeCertificados } from '../recursos/firma/certificados-de-prueba.js';
import { celularAlAzar, crearAppConCelulares, entrar } from './apoyo/app-con-sesiones.js';

// HU-06.03 de punta a punta: el dueño corrige una factura aceptada con una nota; el cajero no puede; la API nunca
// toma montos de la app para las líneas de crédito; un reintento no duplica y otra empresa no ve ni corrige nada.

interface Nota {
  id: string;
  numero: string;
  tipo: string;
  total: string;
  estado: string;
  ventaId: string;
}

const juego = juegoDeCertificados();
const accesoDePrueba = { para: () => Promise.resolve({ certificado: CertificadoDeFirma.de(juego.p12, CONTRASENA_DE_PRUEBA), testSetId: 'set' }) };

describe.skipIf(!hayBase || !hayDueno)('notas crédito y débito (e2e)', { timeout: 30_000 }, () => {
  const celulares = { dueno: celularAlAzar(), cajero: celularAlAzar(), ajeno: celularAlAzar() };
  type Quien = keyof typeof celulares;
  let app: INestApplication;
  const sesion: Record<Quien, string> = { dueno: '', cajero: '', ajeno: '' };
  const empresa = { propia: '', ajena: '' };
  let producto = '';

  const api = () => request(app.getHttpServer());
  const como = (quien: Quien, enEmpresa = empresa.propia) => ({
    get: (ruta: string) => api().get(ruta).set('Authorization', sesion[quien]).set('X-Empresa', enEmpresa),
    post: (ruta: string, cuerpo: object) => api().post(ruta).set('Authorization', sesion[quien]).set('X-Empresa', enEmpresa).send(cuerpo),
  });
  const devolucion = (cambios: object = {}) => ({
    id: randomUUID(),
    tipo: 'credito',
    concepto: 'devolucion',
    motivo: 'El cliente devolvió una gaseosa',
    lineas: [{ orden: 1, cantidad: '1' }],
    ...cambios,
  });

  /** Una venta de 2 gaseosas; si `aceptar`, el dueño de la base la marca aceptada (la DIAN de mentiras). */
  async function vender(aceptar = true): Promise<string> {
    const pedido = { id: randomUUID(), lineas: [{ productoId: producto, cantidad: '2' }], compradorId: null, medioDePago: 'efectivo' };
    const { id } = (await como('cajero').post('/ventas', pedido).expect(201)).body as { id: string };
    if (aceptar) {
      const dueno = await conexionDelDueno();
      try {
        await dueno.query(
          `UPDATE conta.envios_dian SET estado = 'aceptado', proximo_intento_en = NULL
            WHERE id = (SELECT envio_id FROM conta.emisiones_de_venta WHERE venta_id = $1)`,
          [id],
        );
      } finally {
        await dueno.end();
      }
    }
    return id;
  }

  beforeAll(async () => {
    app = await crearAppConCelulares(Object.values(celulares), [], (m) =>
      m
        .overrideProvider(PROVEEDOR_DE_CONFIGURACION_DIAN)
        .useValue(configuracionDePrueba)
        .overrideProvider(PROVEEDOR_DE_ACCESO_DIAN)
        .useValue(accesoDePrueba)
        .overrideProvider(DESPERTADOR)
        .useValue({ programar: () => undefined }),
    );
    for (const quien of Object.keys(sesion) as Quien[]) sesion[quien] = await entrar(app, celulares[quien]);
    const crearEmpresa = async (quien: Quien, razonSocial: string) =>
      ((await api().post('/empresas').set('Authorization', sesion[quien]).send({ razonSocial }).expect(201)).body as { id: string }).id;
    empresa.propia = await crearEmpresa('dueno', 'Tienda Doña Rosa');
    empresa.ajena = await crearEmpresa('ajeno', 'La competencia');
    await como('dueno').post('/miembros', { celular: celulares.cajero, rol: 'cajero' }).expect(201);
    await api().post(`/empresas/${empresa.propia}/invitacion/aceptar`).set('Authorization', sesion.cajero).expect(204);
    producto = (
      (await como('dueno').post('/productos', { id: randomUUID(), nombre: 'Gaseosa 400 ml', precio: '2500', tipoDeIva: 'gravado', tarifaIva: '19' }).expect(201))
        .body as { id: string }
    ).id;
    const dueno = await conexionDelDueno();
    try {
      await crearDatosFiscales(dueno, empresa.propia);
      await crearResolucion(dueno, empresa.propia);
    } finally {
      await dueno.end();
    }
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it('el dueño devuelve una gaseosa: 201 con NC1 y el total que calcula la API; repetir es 200; otro pedido, 409', async () => {
    const ventaId = await vender();
    // La venta dice el orden de cada producto: es lo que la app manda para devolver.
    const { body: venta } = await como('dueno').get(`/ventas/${ventaId}`).expect(200);
    expect((venta as { lineas: unknown[] }).lineas).toEqual([{ orden: 1, descripcion: 'Gaseosa 400 ml', cantidad: '2', total: '5000.00' }]);
    const pedido = devolucion();
    const { body, headers } = await como('dueno').post(`/ventas/${ventaId}/notas`, pedido).expect(201);
    expect(headers['cache-control']).toBe('no-store');
    expect(body).toMatchObject({ numero: 'NC1', tipo: 'credito', total: '2500.00', estado: 'pendiente', ventaId });
    expect((await como('dueno').post(`/ventas/${ventaId}/notas`, pedido).expect(200)).body).toMatchObject({ numero: 'NC1' });
    const { body: choque } = await como('dueno').post(`/ventas/${ventaId}/notas`, { ...pedido, motivo: 'Otro motivo cualquiera' }).expect(409);
    expect(choque).toMatchObject({ codigo: 'nota.id-en-uso' });
    expect((await como('dueno').get(`/notas/${(body as Nota).id}`).expect(200)).body).toMatchObject({ numero: 'NC1' });
    const { body: lista } = await como('dueno').get(`/ventas/${ventaId}/notas`).expect(200);
    expect((lista as Nota[]).map((n) => n.numero)).toEqual(['NC1']);
  });

  it('el cajero no puede corregir ventas ni ver sus notas', async () => {
    const ventaId = await vender();
    await como('cajero').post(`/ventas/${ventaId}/notas`, devolucion()).expect(403);
    await como('cajero').get(`/ventas/${ventaId}/notas`).expect(403);
    await api().post(`/ventas/${ventaId}/notas`).set('X-Empresa', empresa.propia).send(devolucion()).expect(401);
  });

  it('rechaza totales, precios y campos de otro concepto: las líneas de crédito salen de la factura', async () => {
    const ventaId = await vender();
    for (const cuerpo of [
      devolucion({ total: '1' }),
      devolucion({ ventaId: randomUUID() }),
      devolucion({ lineas: [{ orden: 1, cantidad: '1', valor: '1' }] }),
      devolucion({ lineas: [{ orden: 1, cantidad: '1', precio: '1' }] }),
      devolucion({ concepto: 'rebaja', lineas: [{ orden: 1, valor: '100', iva: '0' }] }),
    ]) {
      const { body } = await como('dueno').post(`/ventas/${ventaId}/notas`, cuerpo).expect(400);
      expect(body).toMatchObject({ codigo: 'peticion.campo-invalido' });
    }
    await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ lineas: [{ orden: 1, cantidad: 1 }] })).expect(400);
    // Hallazgo B1: un concepto con nombre del prototipo no rompe la lectura (400, nunca 500).
    for (const concepto of ['__proto__', 'toString', 'constructor']) {
      await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ concepto })).expect(400);
    }
    // Hallazgo B2: el motivo se cuenta por letras, como en la base: 5 emojis bastan.
    await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ motivo: '😀😀😀😀😀' })).expect(201);
    await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ motivo: '😀😀😀😀' })).expect(400);
  });

  it('no pasa del saldo de la factura ni corrige una que la DIAN no ha aceptado', async () => {
    const ventaId = await vender();
    const { body } = await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ lineas: [{ orden: 1, cantidad: '3' }] })).expect(422);
    expect(body).toMatchObject({ codigo: 'nota.cantidad-excede' });
    await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ concepto: 'anulacion', lineas: [] })).expect(201);
    const { body: vacia } = await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion()).expect(422);
    expect(vacia).toMatchObject({ codigo: 'nota.cantidad-excede' });
    const pendiente = await vender(false);
    const { body: noAceptada } = await como('dueno').post(`/ventas/${pendiente}/notas`, devolucion()).expect(409);
    expect(noAceptada).toMatchObject({ codigo: 'nota.factura-no-aceptada' });
  });

  it('la nota débito suma un cargo con su IVA y sale ND', async () => {
    const ventaId = await vender();
    const cargo = { descripcion: 'Intereses de mora', valor: '1190', tipoDeIva: 'gravado', tarifaIva: '19' };
    const { body } = await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ tipo: 'debito', concepto: 'intereses', lineas: [cargo] })).expect(201);
    expect(body).toMatchObject({ tipo: 'debito', numero: expect.stringMatching(/^ND\d+$/) as unknown, total: '1190.00', iva: '190.00' });
    // Hallazgo M1: los cargos no pasan del total de la factura ($5.000) y una factura con débito no se anula entera.
    const enorme = { ...cargo, valor: '1000000000' };
    const { body: excede } = await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ tipo: 'debito', concepto: 'gastos', lineas: [enorme] })).expect(422);
    expect(excede).toMatchObject({ codigo: 'nota.debito-excede' });
    const { body: anular } = await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion({ concepto: 'anulacion', lineas: [] })).expect(409);
    expect(anular).toMatchObject({ codigo: 'nota.factura-con-notas' });
  });

  it('otra empresa no ve ni corrige nada ajeno; un id raro es 404', async () => {
    const ventaId = await vender();
    const { id } = (await como('dueno').post(`/ventas/${ventaId}/notas`, devolucion()).expect(201)).body as Nota;
    await como('ajeno', empresa.ajena).get(`/notas/${id}`).expect(404);
    await como('ajeno', empresa.ajena).get(`/ventas/${ventaId}/notas`).expect(404);
    await como('ajeno', empresa.ajena).post(`/ventas/${ventaId}/notas`, devolucion()).expect(404);
    await como('ajeno', empresa.propia).post(`/ventas/${ventaId}/notas`, devolucion()).expect(404);
    const { body } = await como('dueno').get("/notas/1' OR '1'='1").expect(404);
    expect(body).toMatchObject({ codigo: 'nota.no-encontrada' });
    await como('dueno').post('/ventas/no-es-uuid/notas', devolucion()).expect(404);
  });
});
