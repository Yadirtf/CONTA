import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CertificadoDeFirma } from '../../src/modulos/facturacion/aplicacion/firma/certificado-de-firma.js';
import { DESPERTADOR } from '../../src/modulos/facturacion/aplicacion/puertos/cola-de-trabajos.js';
import { PROVEEDOR_DE_ACCESO_DIAN } from '../../src/modulos/facturacion/aplicacion/puertos/proveedor-de-acceso-dian.js';
import { PROVEEDOR_DE_CONFIGURACION_DIAN } from '../../src/modulos/facturacion/aplicacion/puertos/proveedor-de-configuracion-dian.js';
import { conexionDelDueno, hayBase, hayDueno } from '../integracion/aislamiento/base-de-pruebas.js';
import { aceptarFacturaDeVenta } from '../apoyo/dian-de-mentiras.js';
import { crearDatosFiscales, crearResolucion } from '../integracion/aislamiento/fabricas.js';
import { configuracionDePrueba } from '../integracion/ventas/apoyo.js';
import { CONTRASENA_DE_PRUEBA, juegoDeCertificados } from '../recursos/firma/certificados-de-prueba.js';
import { celularAlAzar, crearAppConCelulares, entrar } from './apoyo/app-con-sesiones.js';

// HU-06.01 de punta a punta: el cajero vende en un toque y ve el estado; la API nunca toma precios de la app, un
// reintento no duplica y otra empresa no ve ni vende nada ajeno. La DIAN no se llama (el despertador está quieto).

interface Venta {
  id: string;
  numero: string;
  total: string;
  iva: string;
  estado: string;
  mensaje: string;
  comprador: string;
  documento: string;
  nombreDelDocumento: string;
}

const juego = juegoDeCertificados();
const accesoDePrueba = { para: () => Promise.resolve({ certificado: CertificadoDeFirma.de(juego.p12, CONTRASENA_DE_PRUEBA), testSetId: 'set' }) };

// Cada prueba hace varias peticiones que firman o leen facturas: contra Neon pasan de los 5 s por defecto de Vitest.
describe.skipIf(!hayBase || !hayDueno)('ventas (e2e)', { timeout: 30_000 }, () => {
  const celulares = { dueno: celularAlAzar(), cajero: celularAlAzar(), ajeno: celularAlAzar() };
  type Quien = keyof typeof celulares;
  let app: INestApplication;
  const sesion: Record<Quien, string> = { dueno: '', cajero: '', ajeno: '' };
  const empresa = { propia: '', ajena: '' };
  const producto = { propio: '', ajeno: '' };

  const api = () => request(app.getHttpServer());
  const como = (quien: Quien, enEmpresa = empresa.propia) => ({
    get: (ruta: string) => api().get(ruta).set('Authorization', sesion[quien]).set('X-Empresa', enEmpresa),
    post: (ruta: string, cuerpo: object) => api().post(ruta).set('Authorization', sesion[quien]).set('X-Empresa', enEmpresa).send(cuerpo),
  });
  const venta = (productoId = producto.propio, cambios: object = {}) => ({
    id: randomUUID(),
    lineas: [{ productoId, cantidad: '2' }],
    compradorId: null,
    medioDePago: 'efectivo',
    ...cambios,
  });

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
    const crearProducto = async (quien: Quien, enEmpresa: string) =>
      (
        (await como(quien, enEmpresa).post('/productos', { id: randomUUID(), nombre: 'Gaseosa 400 ml', precio: '2500', tipoDeIva: 'gravado', tarifaIva: '19' }).expect(201))
          .body as { id: string }
      ).id;
    producto.propio = await crearProducto('dueno', empresa.propia);
    producto.ajeno = await crearProducto('ajeno', empresa.ajena);
    // Solo la empresa propia queda lista para facturar: la ajena no tiene datos fiscales ni resolución.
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

  it('el cajero vende y recibe el número, el total con IVA y el estado pendiente', async () => {
    const { body, headers } = await como('cajero').post('/ventas', venta()).expect(201);
    expect(headers['cache-control']).toBe('no-store');
    expect(body).toMatchObject({ numero: 'SETP990000000', total: '5000.00', iva: '798.32', estado: 'pendiente' });
    expect((body as Venta).comprador).toMatch(/consumidor final/i);
    const leida = await como('cajero').get(`/ventas/${(body as Venta).id}`).expect(200);
    expect((leida.body as Venta).numero).toBe('SETP990000000');
  });

  it('repetir la misma venta devuelve 200 con la guardada; otro pedido con el mismo id es 409', async () => {
    const pedido = venta();
    const primera = await como('cajero').post('/ventas', pedido).expect(201);
    const repetida = await como('cajero').post('/ventas', pedido).expect(200);
    expect((repetida.body as Venta).numero).toBe((primera.body as Venta).numero);
    const { body } = await como('cajero').post('/ventas', { ...pedido, medioDePago: 'transferencia' }).expect(409);
    expect(body).toMatchObject({ codigo: 'venta.id-en-uso' });
  });

  it('rechaza un precio, un total o cualquier campo que la venta no espera', async () => {
    for (const extra of [{ total: '1' }, { precio: '1' }, { empresaId: empresa.ajena }]) {
      const { body } = await como('cajero').post('/ventas', venta(producto.propio, extra)).expect(400);
      expect(body).toMatchObject({ codigo: 'peticion.campo-invalido' });
    }
    const conPrecio = { ...venta(), lineas: [{ productoId: producto.propio, cantidad: '1', precio: '1' }] };
    await como('cajero').post('/ventas', conPrecio).expect(400);
    await como('cajero').post('/ventas', { ...venta(), lineas: [{ productoId: producto.propio, cantidad: 2 }] }).expect(400);
    await como('cajero').post('/ventas', venta(producto.propio, { medioDePago: 'fiado' })).expect(400);
  });

  it('no vende el producto de otra empresa ni deja ver sus ventas', async () => {
    const { body } = await como('cajero').post('/ventas', venta(producto.ajeno)).expect(422);
    expect(body).toMatchObject({ codigo: 'venta.producto-no-encontrado' });
    const propia = (await como('cajero').post('/ventas', venta()).expect(201)).body as Venta;
    await como('ajeno', empresa.ajena).get(`/ventas/${propia.id}`).expect(404);
    // Con su sesión pero la empresa de otro, la guarda responde como si esa empresa no existiera.
    await como('ajeno', empresa.propia).get(`/ventas/${propia.id}`).expect(404);
    await como('ajeno', empresa.propia).post('/ventas', venta()).expect(404);
  });

  it('una empresa sin datos fiscales ni resolución no puede facturar todavía', async () => {
    const { body } = await como('ajeno', empresa.ajena).post('/ventas', venta(producto.ajeno)).expect(409);
    expect(body).toMatchObject({ codigo: 'facturacion.no-habilitada' });
  });

  it('una venta que no existe o un id raro son 404', async () => {
    await como('cajero').get(`/ventas/${randomUUID()}`).expect(404);
    const { body } = await como('cajero').get("/ventas/1' OR '1'='1").expect(404);
    expect(body).toMatchObject({ codigo: 'venta.no-encontrada' });
  });

  it('HU-06.08: el comprobante sale en PDF solo cuando la DIAN aceptó, sin caché y solo para su negocio', async () => {
    const propia = (await como('cajero').post('/ventas', venta()).expect(201)).body as Venta;
    const enCamino = await como('cajero').get(`/ventas/${propia.id}/comprobante`).expect(409);
    expect(enCamino.body).toMatchObject({ codigo: 'comprobante.en-camino' });

    // La DIAN de mentiras: el dueño marca el envío aceptado (la API no puede escribir ese estado a mano).
    const dueno = await conexionDelDueno();
    try {
      await aceptarFacturaDeVenta(dueno, propia.id);
    } finally {
      await dueno.end();
    }
    const pdf = await como('cajero').get(`/ventas/${propia.id}/comprobante`).buffer(true).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['cache-control']).toBe('no-store');
    expect(pdf.headers['content-disposition']).toBe(`attachment; filename="factura-${propia.numero}.pdf"`);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    await como('ajeno', empresa.ajena).get(`/ventas/${propia.id}/comprobante`).expect(404);
    await como('ajeno', empresa.propia).get(`/ventas/${propia.id}/comprobante`).expect(404);
    await api().get(`/ventas/${propia.id}/comprobante`).set('X-Empresa', empresa.propia).expect(401);
    await como('cajero').get('/ventas/no-es-uuid/comprobante').expect(404);

    const { body: recientes } = await como('cajero').get('/ventas').expect(200);
    expect((recientes as Venta[])[0]).toMatchObject({ id: propia.id, estado: 'aceptada' });
    const { body: ajenas } = await como('ajeno', empresa.ajena).get('/ventas').expect(200);
    expect((ajenas as Venta[]).map((v) => v.id)).not.toContain(propia.id);
  });

  it('HU-06.02: sin software POS sale factura; el pedido no puede forzar el tiquete POS', async () => {
    const { body } = await como('cajero').post('/ventas', venta()).expect(201);
    expect(body).toMatchObject({ documento: 'factura', nombreDelDocumento: 'Factura electrónica' });
    await como('cajero').post('/ventas', venta(producto.propio, { documento: 'factura' })).expect(201);
    for (const documento of ['pos', 'FACTURA', 1, 'x'.repeat(500)]) {
      const { body: error } = await como('cajero').post('/ventas', venta(producto.propio, { documento })).expect((r) => expect([400, 422]).toContain(r.status));
      expect((error as { codigo: string }).codigo).toMatch(/peticion.campo-invalido|venta.documento-invalido/);
    }
  });

  it('HU-06.02: con resolución y software POS, la venta a consumidor final sale con tiquete POS', async () => {
    const dueno = await conexionDelDueno();
    try {
      await crearResolucion(dueno, empresa.propia, 1, 1000, { prefijo: 'EPOS', clase: 'pos' });
    } finally {
      await dueno.end();
    }
    configuracionDePrueba.posHabilitado = true;
    try {
      const { body } = await como('cajero').post('/ventas', venta()).expect(201);
      expect(body).toMatchObject({ numero: 'EPOS1', documento: 'pos', nombreDelDocumento: 'Tiquete POS electrónico' });
      const { body: recientes } = await como('cajero').get('/ventas').expect(200);
      expect((recientes as Venta[])[0]).toMatchObject({ id: (body as Venta).id, documento: 'pos' });
      const pedida = (await como('cajero').post('/ventas', venta(producto.propio, { documento: 'factura' })).expect(201)).body as Venta;
      expect(pedida).toMatchObject({ documento: 'factura', numero: expect.stringMatching(/^SETP/) as unknown });
    } finally {
      configuracionDePrueba.posHabilitado = false;
    }
  });

  it('HU-06.05: la venta hecha sin internet llega con su número provisional y sale con número y hora de ahora', async () => {
    const vendidaEn = new Date(Date.now() - 3_600_000).toISOString();
    const sinConexion = { dispositivo: 'C0FFEE01', secuencia: 1, vendidaEn };
    const { body } = await como('cajero').post('/ventas', venta(producto.propio, { sinConexion })).expect(201);
    expect(body).toMatchObject({ provisional: 'P-C0FFEE01-0001', estado: 'pendiente' });
    expect(Math.abs(Date.parse((body as Venta & { emitidaEn: string }).emitidaEn) - Date.now())).toBeLessThan(300_000);
    // Un provisional repetido (un cuaderno copiado a otro celular) no impide facturar: sale sin enlazar.
    const otra = await como('cajero').post('/ventas', venta(producto.propio, { sinConexion })).expect(201);
    expect(otra.body).toMatchObject({ provisional: null, estado: 'pendiente' });
    const conSenal = (await como('cajero').post('/ventas', venta()).expect(201)).body as Venta & { provisional: unknown };
    expect(conSenal.provisional).toBeNull();
  });

  it('HU-06.05: rechaza un número provisional mal formado o con campos de más; una hora imposible no impide facturar', async () => {
    const bien = { dispositivo: 'C0FFEE02', secuencia: 1, vendidaEn: new Date().toISOString() };
    for (const sinConexion of [
      { ...bien, dispositivo: 'c0ffee02' },
      { ...bien, secuencia: '1' },
      { ...bien, vendidaEn: 'ayer' },
      { ...bien, vendidaEn: '2026-11-31T10:00:00Z' },
      { ...bien, emitidaEn: '2020-01-01T00:00:00Z' },
      'P-C0FFEE02-0001',
    ]) {
      const { body } = await como('cajero').post('/ventas', venta(producto.propio, { sinConexion })).expect(400);
      expect((body as { codigo: string }).codigo).toMatch(/peticion.campo-invalido|venta.sin-conexion-invalida/);
    }
    const futura = { ...bien, vendidaEn: new Date(Date.now() + 3_600_000).toISOString() };
    const { body } = await como('cajero').post('/ventas', venta(producto.propio, { sinConexion: futura })).expect(201);
    expect(body).toMatchObject({ provisional: 'P-C0FFEE02-0001' });
    const traza = (await como('dueno').get('/ventas-sin-conexion').expect(200)).body as { ventas: { provisional: string; vendidaEn: unknown }[] };
    expect(traza.ventas.find((v) => v.provisional === 'P-C0FFEE02-0001')?.vendidaEn).toBeNull();
  });

  it('HU-06.05: la trazabilidad sin internet es solo del dueño y del contador, y de su negocio', async () => {
    const sinConexion = { dispositivo: 'C0FFEE03', secuencia: 2, vendidaEn: new Date().toISOString() };
    const vendida = (await como('cajero').post('/ventas', venta(producto.propio, { sinConexion })).expect(201)).body as Venta;
    const { body, headers } = await como('dueno').get('/ventas-sin-conexion').expect(200);
    expect(headers['cache-control']).toBe('no-store');
    const traza = body as {
      celulares: { dispositivo: string; persona: string; faltan: number[] }[];
      ventas: { provisional: string; numero: string; persona: string }[];
    };
    const serie = traza.celulares.find((c) => c.dispositivo === 'C0FFEE03');
    expect(serie).toMatchObject({ faltan: [1] });
    // Quién cobró, con el celular enmascarado (Ley 1581): nunca el número completo.
    expect(serie?.persona).toMatch(/^\+57 \d{3} \*\*\* \d{4}$/);
    expect(traza.ventas).toContainEqual(expect.objectContaining({ provisional: 'P-C0FFEE03-0002', numero: vendida.numero }));
    const { body: negado } = await como('cajero').get('/ventas-sin-conexion').expect(403);
    expect(negado).toMatchObject({ codigo: 'permiso.denegado' });
    const ajena = (await como('ajeno', empresa.ajena).get('/ventas-sin-conexion').expect(200)).body as typeof traza;
    expect(ajena).toEqual({ celulares: [], ventas: [] });
    await como('ajeno', empresa.propia).get('/ventas-sin-conexion').expect(404);
  });

  it('HU-06.07: el dueño ve cuántos números le quedan; el cajero no, y otra empresa no ve los ajenos', async () => {
    const { body, headers } = await como('dueno').get('/numeracion').expect(200);
    expect(headers['cache-control']).toBe('no-store');
    const factura = (body as { clases: { clase: string }[] }).clases.find((c) => c.clase === 'factura');
    expect(factura).toMatchObject({ prefijo: 'SETP', total: 5000001, enUso: true, niveles: [], conRelevo: false, atender: false });
    expect(JSON.stringify(body)).not.toMatch(/clave/i);
    const { body: negado } = await como('cajero').get('/numeracion').expect(403);
    expect(negado).toMatchObject({ codigo: 'permiso.denegado' });
    expect((await como('ajeno', empresa.ajena).get('/numeracion').expect(200)).body).toEqual({ clases: [] });
    await como('ajeno', empresa.propia).get('/numeracion').expect(404);
  });

  it('sin sesión no se vende', async () => {
    await api().post('/ventas').set('X-Empresa', empresa.propia).send(venta()).expect(401);
  });
});
