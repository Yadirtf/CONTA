import type { ContextoDeMiembro, Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { Dinero, exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import {
  exigirAnulacionPermitida,
  exigirDebitoPermitido,
  MAXIMO_DE_NOTAS_POR_EMPRESA_AL_DIA,
  MAXIMO_DE_NOTAS_POR_FACTURA,
  MAXIMO_DE_NOTAS_POR_PERSONA_AL_DIA,
  NotaDeAjuste,
  NumeroDeFactura,
  PREFIJO_DE_NOTA,
  type PedidoDeNota,
  UN_DIA_EN_MS,
} from '../../dominio/index.js';
import {
  ChoqueDeNota,
  facturaNoAceptada,
  limiteDeNotasPorFactura,
  limiteDiarioDeNotas,
  notaConOtroPedido,
  soloFacturas,
} from '../notas/errores-de-nota.js';
import { huellaDeLaNota } from '../notas/huella-de-la-nota.js';
import { lineasDelPedidoDeNota } from '../notas/lineas-del-pedido-de-nota.js';
import type { Despertador } from '../puertos/cola-de-trabajos.js';
import type { ProveedorDeConfiguracionDian } from '../puertos/proveedor-de-configuracion-dian.js';
import type { RepositoriosDeNota } from '../puertos/repositorios-de-nota.js';
import { facturacionNoHabilitada, ventaNoEncontrada } from '../ventas/errores-de-venta.js';
import type { EmitirNota } from './emitir-nota.js';

/** Espera antes de que el reparador retome una emisión que no terminó en la petición. */
const ESPERA_DEL_REPARADOR_MS = 60_000;

export interface NotaRegistrada {
  readonly notaId: string;
  /** false si el id ya era de esta misma nota (un reintento): no se crea otra. */
  readonly nueva: boolean;
}

/**
 * HU-06.03: registra una nota crédito o débito sobre una factura aceptada y la deja en camino a la DIAN.
 * 1. Solo dueño o contador (anular documentos). Un reintento con el mismo pedido devuelve la nota guardada.
 * 2. En una transacción corta: la venta debe ser una factura que la DIAN aceptó; las notas de la empresa y de esa
 *    venta se ponen en fila, se lee lo ya acreditado y las líneas salen de la venta guardada (nunca de montos que mande la app); se
 *    reserva el número de la serie NC o ND y se guardan la nota y su emisión pendiente: todo o nada. La base, con sus
 *    disparadores, vuelve a comprobar que lo acreditado no pase de lo vendido.
 * 3. Después se firma y encola. Si falla, el reparador lo termina con el mismo número y el mismo CUDE.
 */
export class RegistrarNota {
  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeNota>,
    private readonly configuracionDian: ProveedorDeConfiguracionDian,
    private readonly emitir: Pick<EmitirNota, 'ejecutar'>,
    private readonly reloj: Reloj,
    private readonly despertador: Despertador,
  ) {}

  async ejecutar(contexto: ContextoDeMiembro, pedido: PedidoDeNota): Promise<NotaRegistrada> {
    exigirPermiso(contexto.rol, Permiso.AnularDocumentos);
    const huella = await huellaDeLaNota(pedido);
    const previa = await this.notaPrevia(contexto, pedido.id, huella);
    if (previa) return previa;

    const { nitDelFacturador } = await this.configuracionDian.para(contexto, 'factura').catch(() => {
      throw facturacionNoHabilitada();
    });
    const ahora = this.reloj.ahora();

    try {
      await this.unidadDeTrabajo.ejecutar(contexto, async ({ notas, series, emisiones, ventas }) => {
        const guardada = await ventas.conId(pedido.ventaId);
        if (!guardada) throw ventaNoEncontrada();
        if (guardada.venta.datos.clase !== 'factura') throw soloFacturas();
        const factura = await ventas.facturaDe(pedido.ventaId);
        if (factura?.estado !== 'aceptado') throw facturaNoAceptada();
        if (factura.emisor.identificacion.numero !== nitDelFacturador) throw facturacionNoHabilitada();

        // Siempre la empresa primero y después la venta: dos notas nunca se esperan en cruz.
        await notas.bloquearEmpresa();
        await notas.bloquearVenta(pedido.ventaId);
        if ((await notas.contarDesde(new Date(ahora.getTime() - UN_DIA_EN_MS))) >= MAXIMO_DE_NOTAS_POR_EMPRESA_AL_DIA) {
          throw limiteDiarioDeNotas();
        }
        const historial = { ...(await notas.historialDe(pedido.ventaId)), vendido: guardada.venta.total };
        if (historial.notas >= MAXIMO_DE_NOTAS_POR_FACTURA) throw limiteDeNotasPorFactura();
        exigirAnulacionPermitida(pedido.concepto, historial);
        const lineas = lineasDelPedidoDeNota(pedido, guardada.venta, await notas.acreditadoDe(pedido.ventaId));
        if (pedido.tipo === 'debito') exigirDebitoPermitido(historial, Dinero.total(lineas.map((l) => l.desglose.total)));
        if (!(await notas.consumirCupoDePersona(contexto.usuarioId.valor, MAXIMO_DE_NOTAS_POR_PERSONA_AL_DIA))) {
          throw limiteDiarioDeNotas();
        }
        const consecutivo = await series.reservar(pedido.tipo);
        const nota = NotaDeAjuste.registrar({
          id: pedido.id,
          huella,
          ventaId: pedido.ventaId,
          tipo: pedido.tipo,
          concepto: pedido.concepto,
          motivo: pedido.motivo,
          numero: NumeroDeFactura.de(PREFIJO_DE_NOTA[pedido.tipo], consecutivo),
          emitidaEn: ahora,
          lineas,
          creadaPor: contexto.usuarioId.valor,
        });
        if (!(await notas.guardar(nota))) throw new ChoqueDeNota();
        await emisiones.encolar(nota.id, new Date(ahora.getTime() + ESPERA_DEL_REPARADOR_MS));
      });
    } catch (error) {
      if (!(error instanceof ChoqueDeNota)) throw error;
      const ganadora = await this.notaPrevia(contexto, pedido.id, huella);
      if (ganadora) return ganadora;
      throw error;
    }

    await this.emitir.ejecutar(contexto, pedido.id).catch(() => {
      this.despertador.programar(new Date(ahora.getTime() + ESPERA_DEL_REPARADOR_MS));
    });
    return { notaId: pedido.id, nueva: true };
  }

  private async notaPrevia(contexto: ContextoDeMiembro, id: string, huella: string): Promise<NotaRegistrada | null> {
    const guardada = await this.unidadDeTrabajo.ejecutar(contexto, ({ notas }) => notas.huellaDe(id));
    if (guardada === null) return null;
    if (guardada !== huella) throw notaConOtroPedido();
    return { notaId: id, nueva: false };
  }
}
