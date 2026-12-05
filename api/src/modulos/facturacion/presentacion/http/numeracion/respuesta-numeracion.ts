import { ApiProperty } from '@nestjs/swagger';
import { type EstadoDeLaClase, NIVELES_DE_NUMERACION } from '../../../dominio/index.js';

/** Cómo va la numeración de una clase de documento (HU-06.07). */
export class EstadoDeLaClaseRespuesta {
  @ApiProperty({ enum: ['factura', 'pos'] })
  readonly clase!: string;

  @ApiProperty({ format: 'uuid', description: 'La resolución que toma hoy la venta o, si ninguna sirve, la última.' })
  readonly resolucionId!: string;

  @ApiProperty({ example: 'SETP' })
  readonly prefijo!: string;

  @ApiProperty({ example: '18760000001', description: 'Número de la resolución de la DIAN.' })
  readonly numero!: string;

  @ApiProperty({ example: 38, description: 'Números que le quedan.' })
  readonly disponibles!: number;

  @ApiProperty({ example: 500, description: 'Números del rango autorizado.' })
  readonly total!: number;

  @ApiProperty({ example: '2027-06-30', description: 'Último día de vigencia (AAAA-MM-DD).' })
  readonly vigenteHasta!: string;

  @ApiProperty({ description: 'true si la venta de hoy puede tomar un número de esta clase.' })
  readonly enUso!: boolean;

  @ApiProperty({ enum: NIVELES_DE_NUMERACION, isArray: true, description: 'Lo que le pasa, del más grave al menos grave.' })
  readonly niveles!: string[];

  @ApiProperty({ description: 'Hay otra resolución cargada, con números y sin vencer, que seguirá.' })
  readonly conRelevo!: boolean;

  @ApiProperty({ description: 'El dueño tiene que pedir otra resolución a la DIAN y cargarla.' })
  readonly atender!: boolean;
}

export class EstadoDeNumeracionRespuesta {
  @ApiProperty({ type: [EstadoDeLaClaseRespuesta], description: 'Una por clase configurada; vacía si no hay resoluciones.' })
  readonly clases!: EstadoDeLaClaseRespuesta[];
}

export function respuestaDeNumeracion(clases: readonly EstadoDeLaClase[]): EstadoDeNumeracionRespuesta {
  return { clases: clases.map((c) => ({ ...c, niveles: [...c.niveles] })) };
}
