import { type Dinero, ErrorDominio } from '../../../../compartido/dominio/index.js';
import type { FormaDePago } from '../entidades/factura.js';
import type { LineaDeFactura } from '../entidades/linea-de-factura.js';
import { type SubtotalIva, totalesDeLineas } from '../entidades/totales-de-lineas.js';
import type { MomentoDeEmision } from '../objetos-valor/momento-de-emision.js';
import type { NumeroDeFactura } from '../objetos-valor/numero-de-factura.js';
import type { Participante } from '../objetos-valor/participante.js';
import type { TipoDeNota } from './tipo-de-nota.js';

/** La factura que la nota corrige, tal como se aceptó (cac:BillingReference/cac:InvoiceDocumentReference). */
export interface ReferenciaALaFactura {
  readonly numero: string;
  /** CUFE de la factura aceptada. */
  readonly cufe: string;
  /** AAAA-MM-DD de emisión de la factura. */
  readonly fecha: string;
}

/**
 * La nota crédito o débito electrónica tal como va a la DIAN (anexo técnico 1.9, secciones 13.2 y 13.3): referencia
 * la factura por su CUFE, dice el concepto de la corrección y lleva sus propias líneas. Sus totales salen siempre de
 * las líneas, como en la factura. El XML lo arma la infraestructura DIAN.
 */
export class NotaElectronica {
  readonly totalBruto: Dinero;
  readonly totalIva: Dinero;
  readonly baseGravable: Dinero;
  readonly total: Dinero;
  readonly subtotalesIva: readonly SubtotalIva[];

  private constructor(
    readonly tipo: TipoDeNota,
    /** Código DIAN del concepto (DiscrepancyResponse/ResponseCode). */
    readonly codigoDelConcepto: string,
    readonly motivo: string,
    readonly numero: NumeroDeFactura,
    readonly emision: MomentoDeEmision,
    readonly emisor: Participante,
    readonly adquirente: Participante,
    readonly lineas: readonly LineaDeFactura[],
    readonly referencia: ReferenciaALaFactura,
    readonly formaDePago: FormaDePago,
  ) {
    ({
      totalBruto: this.totalBruto,
      totalIva: this.totalIva,
      baseGravable: this.baseGravable,
      total: this.total,
      subtotalesIva: this.subtotalesIva,
    } = totalesDeLineas(lineas));
  }

  static emitir(datos: {
    tipo: TipoDeNota;
    codigoDelConcepto: string;
    motivo: string;
    numero: NumeroDeFactura;
    emision: MomentoDeEmision;
    emisor: Participante;
    adquirente: Participante;
    lineas: readonly LineaDeFactura[];
    referencia: ReferenciaALaFactura;
    formaDePago: FormaDePago;
  }): NotaElectronica {
    const { emisor, lineas, referencia, emision } = datos;
    if (!emisor.identificacion.esNit()) throw new ErrorDominio('nota.emisor-sin-nit', 'El facturador electrónico se identifica con NIT');
    if (!emisor.direccion) throw new ErrorDominio('nota.emisor-sin-direccion', 'El emisor necesita dirección');
    if (lineas.length === 0) throw new ErrorDominio('nota.sin-lineas', 'La nota necesita al menos una línea');
    if (!/^[1-6]$/.test(datos.codigoDelConcepto)) throw new ErrorDominio('nota.concepto-invalido', 'El concepto es un código de la DIAN');
    if (!/^[0-9a-f]{96}$/.test(referencia.cufe)) throw new ErrorDominio('nota.referencia-invalida', 'La factura referida necesita su CUFE');
    if (referencia.fecha > emision.fecha) {
      throw new ErrorDominio('nota.referencia-invalida', 'La nota no puede ser anterior a la factura que corrige');
    }
    return new NotaElectronica(
      datos.tipo,
      datos.codigoDelConcepto,
      datos.motivo,
      datos.numero,
      emision,
      emisor,
      datos.adquirente,
      [...lineas],
      referencia,
      datos.formaDePago,
    );
  }
}
