import type { ContextoDeMiembro, Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { Dinero, exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import {
  claseParaLaVenta,
  conHoraRevisada,
  MAXIMO_DE_VENTAS_POR_EMPRESA_AL_DIA,
  MAXIMO_DE_VENTAS_POR_PERSONA_AL_DIA,
  MomentoDeEmision,
  UN_DIA_EN_MS,
  NumeroDeFactura,
  type PedidoDeVenta,
  Venta,
} from '../../dominio/index.js';
import type { CatalogoDeVenta } from '../puertos/catalogo-de-venta.js';
import type { Despertador } from '../puertos/cola-de-trabajos.js';
import type { ResolucionVigente } from '../puertos/numeracion-de-la-empresa.js';
import type { ProveedorDeConfiguracionDian } from '../puertos/proveedor-de-configuracion-dian.js';
import type { RepositoriosDeVenta } from '../puertos/repositorios-de-venta.js';
import {
  ChoqueDeVenta,
  facturacionNoHabilitada,
  limiteDeVentasPorPersona,
  limiteDiarioDeVentas,
  sinResolucionVigente,
  ventaConOtroPedido,
} from '../ventas/errores-de-venta.js';
import { huellaDelPedido } from '../ventas/huella-del-pedido.js';
import { lineasDelPedido } from '../ventas/lineas-del-pedido.js';
import type { EmitirVenta } from './emitir-venta.js';

/** Espera antes de que el reparador retome una emisión que no terminó en la petición. */
const ESPERA_DEL_REPARADOR_MS = 60_000;

export interface VentaRegistrada {
  readonly ventaId: string;
  /** false si el id ya era de esta misma venta (un reintento): no se crea otra. */
  readonly nueva: boolean;
}

/**
 * HU-06.01: registra una venta y deja su factura en camino a la DIAN.
 * 1. Un reintento con el mismo pedido devuelve la venta guardada; con otro pedido, se rechaza.
 * 2. Antes de gastar un número se comprueba que la empresa puede facturar y se lee el catálogo.
 * 3. En una transacción corta se elige el documento (HU-06.02: tiquete POS si se puede, si no factura), se reserva
 *    el consecutivo de su resolución y se guardan la venta y su emisión pendiente: todo o nada.
 *    HU-06.05: una venta hecha sin internet llega igual, con su número provisional y la hora que dice el celular. El
 *    número fiscal y la hora de emisión son los de ahora (la DIAN exige emisión = firma); lo del celular se guarda
 *    aparte para enlazar el recibo provisional con la factura.
 * 4. Después, fuera de esa transacción, se firma y encola. Si falla, el reparador lo termina (el número ya es de la
 *    venta y el CUFE no cambia, así que no quedan huecos ni duplicados).
 */
export class RegistrarVenta {
  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeVenta>,
    private readonly catalogo: CatalogoDeVenta,
    private readonly configuracionDian: ProveedorDeConfiguracionDian,
    private readonly emitir: Pick<EmitirVenta, 'ejecutar'>,
    private readonly reloj: Reloj,
    private readonly despertador: Despertador,
  ) {}

  async ejecutar(contexto: ContextoDeMiembro, pedido: PedidoDeVenta): Promise<VentaRegistrada> {
    exigirPermiso(contexto.rol, Permiso.Vender);
    const huella = await huellaDelPedido(pedido);
    const previa = await this.ventaPrevia(contexto, pedido.id, huella);
    if (previa) return this.conProvisional(contexto, pedido, previa);

    const { nitDelFacturador } = await this.configuracionDian.para(contexto, 'factura').catch(() => {
      throw facturacionNoHabilitada();
    });
    const posHabilitado = await this.posHabilitado(contexto, pedido, nitDelFacturador);
    const loQueSeVende = await this.catalogo.leer(contexto, pedido.lineas.map((l) => l.productoId), pedido.compradorId);
    const { lineas, comprador } = lineasDelPedido(pedido, loQueSeVende);
    const ahora = this.reloj.ahora();
    const fecha = MomentoDeEmision.desde(ahora).fecha;
    const base = Dinero.total(lineas.map((l) => l.desglose.base));

    try {
      await this.unidadDeTrabajo.ejecutar(contexto, async ({ ventas, numeracion, emisiones, preferencias, sinConexion }) => {
        const emisor = await numeracion.emisor();
        if (!emisor || emisor.identificacion.numero !== nitDelFacturador) throw facturacionNoHabilitada();
        const resolucionPos = posHabilitado ? await numeracion.resolucionVigente(fecha, 'pos') : null;
        const clase = claseParaLaVenta({
          preferencia: pedido.documento,
          conComprador: pedido.compradorId !== null,
          base,
          fecha,
          posDisponible: resolucionPos !== null,
          siempreFactura: resolucionPos !== null && (await preferencias.siempreFactura()),
        });
        const vigente: ResolucionVigente | null = clase === 'pos' ? resolucionPos : await numeracion.resolucionVigente(fecha, 'factura');
        if (!vigente) throw sinResolucionVigente();
        // Reservar primero bloquea la resolución: las ventas de la empresa se cuentan en fila y el tope no se pasa.
        const consecutivo = await numeracion.reservarConsecutivo(vigente.id);
        if (consecutivo === null) throw sinResolucionVigente();
        if ((await ventas.contarDesde(new Date(ahora.getTime() - UN_DIA_EN_MS))) >= MAXIMO_DE_VENTAS_POR_EMPRESA_AL_DIA) {
          throw limiteDiarioDeVentas();
        }
        if (!(await ventas.consumirCupoDePersona(contexto.usuarioId.valor, MAXIMO_DE_VENTAS_POR_PERSONA_AL_DIA))) {
          throw limiteDeVentasPorPersona();
        }
        const venta = Venta.registrar({
          id: pedido.id,
          huella,
          numero: NumeroDeFactura.de(vigente.resolucion.prefijo, consecutivo),
          clase,
          emitidaEn: ahora,
          comprador,
          lineas,
          medioDePago: pedido.medioDePago,
          creadaPor: contexto.usuarioId.valor,
        });
        if (!(await ventas.guardar(venta, vigente.id))) throw new ChoqueDeVenta();
        // Facturar lo cobrado pesa más que el enlace: si el provisional choca (un cuaderno copiado a otro celular),
        // la venta se registra igual, sin provisional, y la app lo ve en la respuesta.
        if (pedido.sinConexion) await sinConexion.registrar(venta.id, conHoraRevisada(pedido.sinConexion, ahora));
        await emisiones.encolar(venta.id, new Date(ahora.getTime() + ESPERA_DEL_REPARADOR_MS));
      });
    } catch (error) {
      // La transacción se deshizo, con su número. Quien ganó la carrera ya guardó la venta: se responde con ella.
      if (!(error instanceof ChoqueDeVenta)) throw error;
      const ganadora = await this.ventaPrevia(contexto, pedido.id, huella);
      if (ganadora) return ganadora;
      throw error;
    }

    // Firmar y encolar no deshace la venta si falla: queda pendiente y el reparador la termina.
    await this.emitir.ejecutar(contexto, pedido.id).catch(() => {
      this.despertador.programar(new Date(ahora.getTime() + ESPERA_DEL_REPARADOR_MS));
    });
    return { ventaId: pedido.id, nueva: true };
  }

  /**
   * ¿Puede salir un tiquete POS? Solo si se dejó en automático, a consumidor final, y la empresa tiene el software
   * POS del mismo facturador. Si no, ni se busca la resolución POS. Una configuración POS que falla no impide vender:
   * la venta sale con factura.
   */
  private async posHabilitado(contexto: ContextoDeMiembro, pedido: PedidoDeVenta, nit: string): Promise<boolean> {
    if (pedido.documento !== 'automatico' || pedido.compradorId !== null) return false;
    return this.configuracionDian.para(contexto, 'pos').then(
      (pos) => pos.nitDelFacturador === nit,
      () => false,
    );
  }

  /**
   * HU-06.05: la venta con señal llegó pero su respuesta se perdió, y el celular la reenvía desde su cola con un número
   * provisional. Es la misma venta; se intenta enlazar el provisional para que la serie del celular no muestre un
   * salto. Solo lo enlaza quien la cobró: nadie puede meter la venta de otra persona en su serie. Si no se puede (ya
   * tenía uno, ese número es de otra venta, o la venta no se emitió ni ahora ni a la hora que dice el celular), la
   * venta no cambia.
   */
  private async conProvisional(
    contexto: ContextoDeMiembro,
    pedido: PedidoDeVenta,
    previa: VentaRegistrada,
  ): Promise<VentaRegistrada> {
    const declarada = pedido.sinConexion;
    if (declarada) {
      await this.unidadDeTrabajo
        .ejecutar(contexto, async ({ ventas, sinConexion }) => {
          if ((await ventas.conId(previa.ventaId))?.venta.datos.creadaPor !== contexto.usuarioId.valor) return;
          if ((await sinConexion.provisionalDe(previa.ventaId)) !== null) return;
          await sinConexion.registrar(previa.ventaId, conHoraRevisada(declarada, this.reloj.ahora()));
        })
        .catch(() => undefined);
    }
    return previa;
  }

  private async ventaPrevia(contexto: ContextoDeMiembro, id: string, huella: string): Promise<VentaRegistrada | null> {
    const guardada = await this.unidadDeTrabajo.ejecutar(contexto, ({ ventas }) => ventas.huellaDe(id));
    if (guardada === null) return null;
    if (guardada !== huella) throw ventaConOtroPedido();
    return { ventaId: id, nueva: false };
  }
}
