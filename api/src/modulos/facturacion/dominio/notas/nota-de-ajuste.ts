import { Dinero, ErrorDominio } from '../../../../compartido/dominio/index.js';
import { LineaDeFactura } from '../entidades/linea-de-factura.js';
import { MomentoDeEmision } from '../objetos-valor/momento-de-emision.js';
import type { NumeroDeFactura } from '../objetos-valor/numero-de-factura.js';
import type { Participante } from '../objetos-valor/participante.js';
import { TOTAL_MAXIMO } from '../ventas/limites-de-ventas.js';
import { codigoDianDe } from '../ventas/medio-de-pago.js';
import type { Venta } from '../ventas/venta.js';
import { CODIGO_DIAN_DEL_CONCEPTO, type ConceptoDeNota, CONCEPTOS_DE_CREDITO } from './concepto-de-nota.js';
import type { LineaDeNota } from './linea-de-nota.js';
import { NotaElectronica, type ReferenciaALaFactura } from './nota-electronica.js';
import { PREFIJO_DE_NOTA, type TipoDeNota } from './tipo-de-nota.js';

export interface DatosDeNota {
  readonly id: string;
  /** SHA-256 del pedido: el mismo id con otro pedido no es un reintento. */
  readonly huella: string;
  readonly ventaId: string;
  readonly tipo: TipoDeNota;
  readonly concepto: ConceptoDeNota;
  readonly motivo: string;
  readonly numero: NumeroDeFactura;
  readonly emitidaEn: Date;
  readonly lineas: readonly LineaDeNota[];
  readonly creadaPor: string;
}

/**
 * Una nota crédito o débito sobre una venta (HU-06.03). No cambia nunca: si tiene un error, se corrige con otra nota.
 * De aquí sale la nota electrónica, siempre igual para la misma nota, así que su CUDE no cambia aunque la firma se
 * repita.
 */
export class NotaDeAjuste {
  readonly base: Dinero;
  readonly iva: Dinero;
  readonly total: Dinero;

  private constructor(readonly datos: DatosDeNota) {
    this.base = Dinero.total(datos.lineas.map((l) => l.desglose.base));
    this.iva = Dinero.total(datos.lineas.map((l) => l.desglose.iva));
    this.total = this.base.sumar(this.iva);
  }

  static registrar(datos: DatosDeNota): NotaDeAjuste {
    if (datos.numero.prefijo !== PREFIJO_DE_NOTA[datos.tipo]) {
      throw new ErrorDominio('nota.prefijo-invalido', 'El prefijo no es el de la serie de este tipo de nota');
    }
    const esDeCredito = (CONCEPTOS_DE_CREDITO as readonly string[]).includes(datos.concepto);
    if (esDeCredito !== (datos.tipo === 'credito')) {
      throw new ErrorDominio('nota.concepto-invalido', 'El concepto no corresponde al tipo de nota');
    }
    if (datos.lineas.length === 0) throw new ErrorDominio('nota.sin-lineas', 'La nota necesita al menos una línea');
    const nota = new NotaDeAjuste({ ...datos, lineas: [...datos.lineas] });
    if (nota.total.esCero() || nota.total.monto.comparar(TOTAL_MAXIMO) > 0) {
      throw new ErrorDominio('nota.total-invalido', 'Una nota vale más de cero y hasta $1.000.000.000');
    }
    return nota;
  }

  /** Nota leída de la base: ya se validó al registrarla. */
  static guardada(datos: DatosDeNota): NotaDeAjuste {
    return new NotaDeAjuste(datos);
  }

  get id(): string {
    return this.datos.id;
  }

  /**
   * La nota electrónica: el adquirente y el medio de pago son los de la factura que corrige, y la referencia es esa
   * factura tal como la aceptó la DIAN.
   */
  aDocumento(emisor: Participante, venta: Venta, referencia: ReferenciaALaFactura): NotaElectronica {
    if (venta.id !== this.datos.ventaId) throw new ErrorDominio('nota.venta-distinta', 'La nota no es de esa venta');
    return NotaElectronica.emitir({
      tipo: this.datos.tipo,
      codigoDelConcepto: CODIGO_DIAN_DEL_CONCEPTO[this.datos.concepto],
      motivo: this.datos.motivo,
      numero: this.datos.numero,
      emision: MomentoDeEmision.desde(this.datos.emitidaEn),
      emisor,
      adquirente: venta.datos.comprador,
      lineas: this.datos.lineas.map((l) =>
        LineaDeFactura.desdeDesglose({
          descripcion: l.descripcion,
          cantidad: l.cantidad.aTexto(),
          unidad: l.unidad,
          codigo: l.codigo,
          desglose: l.desglose,
          tarifaIva: l.iva.tarifa,
        }),
      ),
      referencia,
      formaDePago: { metodo: 'contado', medio: codigoDianDe(venta.datos.medioDePago), vence: null },
    });
  }
}
