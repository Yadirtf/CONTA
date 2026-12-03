import type pg from 'pg';
import type { ContextoDeMiembro } from '../../../src/compartido/aplicacion/index.js';
import type { BaseDeDatos } from '../../../src/compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../../src/compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { CompletarNotasPendientes } from '../../../src/modulos/facturacion/aplicacion/comandos/completar-notas-pendientes.js';
import { EmitirNota } from '../../../src/modulos/facturacion/aplicacion/comandos/emitir-nota.js';
import { FirmarDocumentoElectronico } from '../../../src/modulos/facturacion/aplicacion/comandos/firmar-documento-electronico.js';
import { ProcesarEnvioDian } from '../../../src/modulos/facturacion/aplicacion/comandos/procesar-envio-dian.js';
import { RegistrarNota } from '../../../src/modulos/facturacion/aplicacion/comandos/registrar-nota.js';
import { SolicitarEnvioDian } from '../../../src/modulos/facturacion/aplicacion/comandos/solicitar-envio-dian.js';
import { ConsultarNota } from '../../../src/modulos/facturacion/aplicacion/consultas/consultar-nota.js';
import { ListarNotasDeVenta } from '../../../src/modulos/facturacion/aplicacion/consultas/listar-notas-de-venta.js';
import type { RepositoriosDeNota } from '../../../src/modulos/facturacion/aplicacion/puertos/repositorios-de-nota.js';
import type { ServicioWebDian } from '../../../src/modulos/facturacion/aplicacion/puertos/servicio-web-dian.js';
import { pedidoDeVenta, RespuestaDeLaDian } from '../../../src/modulos/facturacion/dominio/index.js';
import { FirmadorXadesDian } from '../../../src/modulos/facturacion/infraestructura/dian-directa/firma/firmador-xades-dian.js';
import { GeneradorUblDian } from '../../../src/modulos/facturacion/infraestructura/dian-directa/ubl/generador-ubl-dian.js';
import { ColaDeEmisionDeNotasPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/notas/cola-de-emision-de-notas-postgres.js';
import { NotasPendientesPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/notas/notas-pendientes-postgres.js';
import { RepositorioDeNotasPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/notas/repositorio-de-notas-postgres.js';
import { SeriesDeNotasPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/notas/series-de-notas-postgres.js';
import { RepositorioDeVentasPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/ventas/repositorio-de-ventas-postgres.js';
import { nuevoId } from '../aislamiento/base-de-pruebas.js';
import { RelojDePrueba, unidadDeTrabajoDeEnvios } from '../envio-dian/apoyo.js';
import { escenario, type Escenario, pedido } from '../ventas/apoyo.js';

// Piezas reales para probar las notas (HU-06.03) contra PostgreSQL: la venta sale con la firma real y la DIAN de
// mentiras la acepta; la nota usa la misma persistencia, UBL y firma que la API.

const APPLICATION_RESPONSE = Buffer.from('<ApplicationResponse/>').toString('base64');

/** La DIAN de mentiras: recibe el ZIP y después lo acepta. */
const dianQueAcepta: ServicioWebDian = {
  enviarSetDePruebas: () => Promise.resolve({ tipo: 'recibido', zipKey: 'zip-de-prueba' }),
  consultarValidacion: () =>
    Promise.resolve(RespuestaDeLaDian.de({ valida: true, codigo: '00', descripcion: 'Procesado Correctamente', mensajes: [], documento: APPLICATION_RESPONSE })),
};

export interface EscenarioDeNotas {
  readonly venta: Escenario;
  /** El mismo usuario como dueño: las notas piden Permiso.AnularDocumentos. */
  readonly duenio: ContextoDeMiembro;
  readonly registrar: RegistrarNota;
  readonly consultar: ConsultarNota;
  readonly listar: ListarNotasDeVenta;
  readonly reparador: CompletarNotasPendientes;
  /**
   * El reparador con una sola nota de esta empresa en su lote. La rama de Neon de CI guarda notas de corridas anteriores
   * (conta_api no borra) y el lote real, de todas las empresas, puede no llegar a la de la prueba.
   */
  reparadorDe(notaId: string): CompletarNotasPendientes;
  readonly uow: UnidadDeTrabajoPostgres<RepositoriosDeNota>;
  /** Vende 3 gaseosas (IVA 19 %) y un arroz (excluido); si `aceptar`, la DIAN de mentiras acepta la factura. */
  vender(aceptar?: boolean): Promise<string>;
  /** Pasa un envío por la DIAN de mentiras hasta «aceptado». */
  aceptarEnvio(envioId: string): Promise<void>;
}

export async function escenarioDeNotas(baseDeDatos: BaseDeDatos, dueno: pg.Client): Promise<EscenarioDeNotas> {
  const venta = await escenario(baseDeDatos);
  const duenio: ContextoDeMiembro = { ...venta.miembro, rol: 'dueno' };
  const reloj = new RelojDePrueba(new Date());
  const despertador = { programar: () => undefined };
  const uow = new UnidadDeTrabajoPostgres<RepositoriosDeNota>(baseDeDatos, (e) => ({
    notas: new RepositorioDeNotasPostgres(e),
    series: new SeriesDeNotasPostgres(e),
    emisiones: new ColaDeEmisionDeNotasPostgres(e),
    ventas: new RepositorioDeVentasPostgres(e),
  }));
  const emitir = new EmitirNota(
    uow,
    venta.configuracion,
    venta.acceso,
    new GeneradorUblDian(),
    new FirmarDocumentoElectronico(new FirmadorXadesDian(reloj)),
    new SolicitarEnvioDian(unidadDeTrabajoDeEnvios(baseDeDatos), reloj, despertador),
    reloj,
  );

  async function aceptarEnvio(envioId: string): Promise<void> {
    const procesar = () =>
      new ProcesarEnvioDian(unidadDeTrabajoDeEnvios(baseDeDatos), dianQueAcepta, venta.acceso, new RelojDePrueba(new Date()), despertador).ejecutar({
        empresaId: venta.miembro.empresaId,
        envioId,
      });
    await procesar();
    await dueno.query(`UPDATE conta.envios_dian SET proximo_intento_en = now() - interval '1 second' WHERE id = $1`, [envioId]);
    await procesar();
  }

  async function vender(aceptar = true): Promise<string> {
    const { ventaId } = await venta.registrar.ejecutar(venta.miembro, pedidoDeVenta(pedido(venta.productos, { id: nuevoId() })));
    if (aceptar) {
      const envio = await venta.uow.ejecutar(venta.miembro, ({ ventas }) => ventas.envioDe(ventaId));
      await aceptarEnvio(envio?.envioId as string);
    }
    return ventaId;
  }

  return {
    venta,
    duenio,
    registrar: new RegistrarNota(uow, venta.configuracion, emitir, reloj, despertador),
    consultar: new ConsultarNota(uow),
    listar: new ListarNotasDeVenta(uow),
    reparador: new CompletarNotasPendientes(new NotasPendientesPostgres(baseDeDatos), emitir, reloj),
    reparadorDe: (notaId) =>
      new CompletarNotasPendientes({ tomarVencidas: () => Promise.resolve([{ empresaId: venta.miembro.empresaId, notaId }]) }, emitir, reloj),
    uow,
    vender,
    aceptarEnvio,
  };
}
