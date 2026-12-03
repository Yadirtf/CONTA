import { ApiProperty } from '@nestjs/swagger';
import type { TrazabilidadSinConexion } from '../../../aplicacion/consultas/consultar-trazabilidad-sin-conexion.js';

/** La serie de recibos provisionales de una persona en un celular (HU-06.05). */
export class SerieDeCelularRespuesta {
  @ApiProperty({ example: 'A1B2C3D4', description: 'El celular, como aparece en el recibo P-A1B2C3D4-0007.' })
  readonly dispositivo!: string;

  @ApiProperty({ example: '+57 300 *** 4567', description: 'Quién cobró: su celular enmascarado.' })
  readonly persona!: string;

  @ApiProperty({ example: 12, description: 'Recibos de este celular que ya llegaron con su factura.' })
  readonly recibidas!: number;

  @ApiProperty({ example: 14, description: 'El número de recibo más alto que llegó.' })
  readonly ultima!: number;

  @ApiProperty({ type: [Number], example: [5, 7], description: 'Los primeros recibos que faltan (hasta 50): siguen en el celular o se borraron.' })
  readonly faltan!: number[];

  @ApiProperty({ example: 2, description: 'Cuántos recibos faltan en total.' })
  readonly totalQueFalta!: number;

  @ApiProperty({
    type: [Number],
    example: [3],
    description: 'Recibos que llegaron después de uno mayor (hasta 50): una venta atascada o puesta para tapar un salto.',
  })
  readonly fueraDeOrden!: number[];

  @ApiProperty({ example: '2026-12-03T15:00:00.000Z' })
  readonly ultimaLlegada!: string;
}

/** Un recibo provisional con su factura y sus dos horas. */
export class VentaSinConexionRespuesta {
  @ApiProperty({ format: 'uuid' })
  readonly ventaId!: string;

  @ApiProperty({ example: 'P-A1B2C3D4-0007' })
  readonly provisional!: string;

  @ApiProperty({ example: '+57 300 *** 4567', description: 'Quién cobró: su celular enmascarado.' })
  readonly persona!: string;

  @ApiProperty({ example: 'SETP990000123', description: 'El número de la factura (o del tiquete POS).' })
  readonly numero!: string;

  @ApiProperty({ example: '7500.00' })
  readonly total!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-03T10:04:05.000Z',
    description: 'Cuándo se cobró, según la hora del celular. null si esa hora era imposible (reloj dañado).',
  })
  readonly vendidaEn!: string | null;

  @ApiProperty({ example: '2026-12-03T15:00:00.000Z', description: 'Cuándo llegó a la API y se emitió la factura.' })
  readonly recibidaEn!: string;
}

export class TrazabilidadSinConexionRespuesta {
  @ApiProperty({ type: [SerieDeCelularRespuesta] })
  readonly celulares!: SerieDeCelularRespuesta[];

  @ApiProperty({ type: [VentaSinConexionRespuesta], description: 'Las 100 más recientes, la que llegó más tarde primero.' })
  readonly ventas!: VentaSinConexionRespuesta[];
}

export function respuestaDeTrazabilidad(t: TrazabilidadSinConexion): TrazabilidadSinConexionRespuesta {
  return {
    celulares: t.celulares.map((c) => ({
      dispositivo: c.dispositivo,
      persona: c.persona,
      recibidas: c.recibidas,
      ultima: c.ultima,
      faltan: [...c.faltan],
      totalQueFalta: c.totalQueFalta,
      fueraDeOrden: [...c.fueraDeOrden],
      ultimaLlegada: c.ultimaLlegada.toISOString(),
    })),
    ventas: t.ventas.map((v) => ({
      ventaId: v.ventaId,
      provisional: v.provisional,
      persona: v.persona,
      numero: v.numero,
      total: v.total,
      vendidaEn: v.vendidaEn?.toISOString() ?? null,
      recibidaEn: v.recibidaEn.toISOString(),
    })),
  };
}
