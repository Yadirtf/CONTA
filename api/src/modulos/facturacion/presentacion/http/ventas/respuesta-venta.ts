import { ApiProperty } from '@nestjs/swagger';
import type { VentaConEstado } from '../../../aplicacion/consultas/consultar-venta.js';
import { CLASES_DE_DOCUMENTO, type ClaseDeDocumento, type EstadoDeLaVenta, NOMBRE_CORTO_DEL_DOCUMENTO } from '../../../dominio/index.js';

const ESTADOS: readonly EstadoDeLaVenta[] = ['pendiente', 'aceptada', 'rechazada'];

/** Lo que dice cada estado en el modo simple. */
const MENSAJES: Readonly<Record<EstadoDeLaVenta, string>> = {
  pendiente: 'Guardada. Se está enviando a la DIAN.',
  aceptada: 'La DIAN la aprobó.',
  rechazada: 'La DIAN no la aceptó.',
};

const DEMORADA = 'Guardada. Hay una demora para enviarla a la DIAN; seguimos intentando.';

/** Una línea de la venta, para elegir qué se devuelve en una nota (HU-06.03). */
export class LineaDeVentaRespuesta {
  @ApiProperty({ example: 1, description: 'El orden del producto en la factura: es el que piden las notas.' })
  readonly orden!: number;

  @ApiProperty({ example: 'Gaseosa 400 ml' })
  readonly descripcion!: string;

  @ApiProperty({ example: '3' })
  readonly cantidad!: string;

  @ApiProperty({ example: '7500.00', description: 'Con IVA.' })
  readonly total!: string;
}

export class RespuestaVenta {
  @ApiProperty({ format: 'uuid' })
  readonly id!: string;

  @ApiProperty({ example: 'SETP990000123', description: 'Número del documento: prefijo y consecutivo de la resolución.' })
  readonly numero!: string;

  @ApiProperty({ enum: CLASES_DE_DOCUMENTO, description: 'factura (factura electrónica) o pos (tiquete POS electrónico).' })
  readonly documento!: ClaseDeDocumento;

  @ApiProperty({ example: 'Tiquete POS electrónico', description: 'El nombre del documento para mostrar.' })
  readonly nombreDelDocumento!: string;

  @ApiProperty({ example: '2026-11-27T15:04:05.000Z' })
  readonly emitidaEn!: string;

  @ApiProperty({ example: 'Consumidor final' })
  readonly comprador!: string;

  @ApiProperty({ example: '7500.00', description: 'Lo que pagó el comprador, con IVA.' })
  readonly total!: string;

  @ApiProperty({ example: '1197.48' })
  readonly iva!: string;

  @ApiProperty({ type: [LineaDeVentaRespuesta] })
  readonly lineas!: LineaDeVentaRespuesta[];

  @ApiProperty({ enum: ESTADOS, description: 'pendiente (guardada, va a la DIAN), aceptada o rechazada.' })
  readonly estado!: EstadoDeLaVenta;

  @ApiProperty({ example: 'Guardada. Se está enviando a la DIAN.' })
  readonly mensaje!: string;

  @ApiProperty({ type: [String], description: 'Por qué la DIAN la rechazó; vacío en los demás estados.' })
  readonly motivos!: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'P-A1B2C3D4-0007',
    description: 'Número del recibo provisional si se vendió sin internet (HU-06.05); null si se vendió con señal.',
  })
  readonly provisional!: string | null;
}

export function respuestaDeVenta({ venta, estado, motivos, demorada, provisional }: VentaConEstado): RespuestaVenta {
  const { datos } = venta;
  return {
    id: datos.id,
    numero: datos.numero.aTexto(),
    documento: datos.clase,
    nombreDelDocumento: NOMBRE_CORTO_DEL_DOCUMENTO[datos.clase],
    emitidaEn: datos.emitidaEn.toISOString(),
    comprador: datos.comprador.razonSocial,
    total: venta.total.aTexto(),
    iva: venta.iva.aTexto(),
    lineas: datos.lineas.map((l, i) => ({
      orden: i + 1,
      descripcion: l.articulo.nombre,
      cantidad: l.cantidad.aTexto(),
      total: l.desglose.total.aTexto(),
    })),
    estado,
    mensaje: estado === 'pendiente' && demorada ? DEMORADA : MENSAJES[estado],
    motivos: [...motivos],
    provisional,
  };
}
