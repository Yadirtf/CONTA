import { ApiProperty } from '@nestjs/swagger';
import type { NotaConEstado } from '../../../aplicacion/consultas/consultar-nota.js';
import type { ResumenDeNota } from '../../../aplicacion/puertos/repositorio-de-notas.js';
import {
  type EstadoDeLaVenta,
  estadoDeLaVenta,
  NOMBRE_DE_LA_NOTA,
  NOMBRE_DEL_CONCEPTO,
  type NotaDeAjuste,
  TIPOS_DE_NOTA,
  type TipoDeNota,
} from '../../../dominio/index.js';

const ESTADOS: readonly EstadoDeLaVenta[] = ['pendiente', 'aceptada', 'rechazada'];

const MENSAJES: Readonly<Record<EstadoDeLaVenta, string>> = {
  pendiente: 'Guardada. Se está enviando a la DIAN.',
  aceptada: 'La DIAN la aprobó.',
  rechazada: 'La DIAN no la aceptó.',
};

const DEMORADA = 'Guardada. Hay una demora para enviarla a la DIAN; seguimos intentando.';

export class LineaDeNotaRespuesta {
  @ApiProperty({ example: 'Gaseosa 400 ml' })
  readonly descripcion!: string;

  @ApiProperty({ example: '1' })
  readonly cantidad!: string;

  @ApiProperty({ example: '2500.00', description: 'Con IVA.' })
  readonly total!: string;
}

export class RespuestaNota {
  @ApiProperty({ format: 'uuid' })
  readonly id!: string;

  @ApiProperty({ format: 'uuid', description: 'La venta que corrige.' })
  readonly ventaId!: string;

  @ApiProperty({ example: 'NC1', description: 'Número de la nota: NC o ND y su consecutivo.' })
  readonly numero!: string;

  @ApiProperty({ enum: TIPOS_DE_NOTA })
  readonly tipo!: TipoDeNota;

  @ApiProperty({ example: 'Nota crédito electrónica' })
  readonly nombreDelDocumento!: string;

  @ApiProperty({ example: 'devolucion' })
  readonly concepto!: string;

  @ApiProperty({ example: 'Devolución parcial de los bienes y/o no aceptación parcial del servicio' })
  readonly nombreDelConcepto!: string;

  @ApiProperty({ example: 'El cliente devolvió una gaseosa' })
  readonly motivo!: string;

  @ApiProperty({ example: '2026-11-27T15:04:05.000Z' })
  readonly emitidaEn!: string;

  @ApiProperty({ example: '2500.00', description: 'Lo que la nota baja (crédito) o sube (débito), con IVA.' })
  readonly total!: string;

  @ApiProperty({ example: '399.16' })
  readonly iva!: string;

  @ApiProperty({ type: [LineaDeNotaRespuesta] })
  readonly lineas!: LineaDeNotaRespuesta[];

  @ApiProperty({ enum: ESTADOS, description: 'pendiente (guardada, va a la DIAN), aceptada o rechazada.' })
  readonly estado!: EstadoDeLaVenta;

  @ApiProperty({ example: 'Guardada. Se está enviando a la DIAN.' })
  readonly mensaje!: string;

  @ApiProperty({ type: [String], description: 'Por qué la DIAN la rechazó; vacío en los demás estados.' })
  readonly motivos!: string[];
}

function respuesta(nota: NotaDeAjuste, estado: EstadoDeLaVenta, mensaje: string, motivos: readonly string[]): RespuestaNota {
  const { datos } = nota;
  return {
    id: datos.id,
    ventaId: datos.ventaId,
    numero: datos.numero.aTexto(),
    tipo: datos.tipo,
    nombreDelDocumento: NOMBRE_DE_LA_NOTA[datos.tipo],
    concepto: datos.concepto,
    nombreDelConcepto: NOMBRE_DEL_CONCEPTO[datos.concepto],
    motivo: datos.motivo,
    emitidaEn: datos.emitidaEn.toISOString(),
    total: nota.total.aTexto(),
    iva: nota.iva.aTexto(),
    lineas: datos.lineas.map((l) => ({ descripcion: l.descripcion, cantidad: l.cantidad.aTexto(), total: l.desglose.total.aTexto() })),
    estado,
    mensaje,
    motivos: [...motivos],
  };
}

export function respuestaDeNota({ nota, estado, motivos, demorada }: NotaConEstado): RespuestaNota {
  return respuesta(nota, estado, estado === 'pendiente' && demorada ? DEMORADA : MENSAJES[estado], motivos);
}

/** En la lista no se leen los motivos del rechazo: se ven al abrir la nota. */
export function respuestaDeNotaEnLista({ nota, estadoDelEnvio }: ResumenDeNota): RespuestaNota {
  const estado = estadoDeLaVenta(estadoDelEnvio);
  return respuesta(nota, estado, MENSAJES[estado], []);
}
