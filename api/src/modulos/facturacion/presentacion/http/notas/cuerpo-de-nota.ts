import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CONCEPTOS_DE_CREDITO, CONCEPTOS_DE_DEBITO, TIPOS_DE_NOTA, type TipoDeNota } from '../../../dominio/index.js';

/** Una línea de la nota. Qué campos lleva depende del concepto; uno de otro concepto se rechaza. */
export class LineaDeNotaPedida {
  @ApiPropertyOptional({ example: 1, description: 'devolucion, rebaja y ajuste-de-precio: el orden del producto en la factura (1, 2…).' })
  readonly orden?: number;

  @ApiPropertyOptional({ example: '1', description: 'devolucion: cuántas unidades vuelven (no más de las que quedan).' })
  readonly cantidad?: string;

  @ApiPropertyOptional({
    example: '1000',
    description: 'rebaja y ajuste-de-precio: cuánto baja la línea, con IVA. Cargos de nota débito: el valor del cargo, con IVA.',
  })
  readonly valor?: string;

  @ApiPropertyOptional({ example: 'Intereses de mora', description: 'Cargos de nota débito: qué se cobra.' })
  readonly descripcion?: string;

  @ApiPropertyOptional({ enum: ['gravado', 'exento', 'excluido'], description: 'Cargos de nota débito.' })
  readonly tipoDeIva?: string;

  @ApiPropertyOptional({ enum: ['19', '5', '0'], nullable: true, description: 'Cargos de nota débito gravados (19 o 5) o exentos (0).' })
  readonly tarifaIva?: string | null;
}

/** Una corrección de una factura aceptada (HU-06.03). No lleva totales: la API los calcula de la factura. */
export class NuevaNota {
  @ApiProperty({ format: 'uuid', description: 'Lo elige la app: repetir la petición con el mismo id no crea dos notas.' })
  readonly id!: string;

  @ApiProperty({ enum: TIPOS_DE_NOTA, description: 'credito baja lo que se cobró; debito lo sube.' })
  readonly tipo!: TipoDeNota;

  @ApiProperty({
    enum: [...CONCEPTOS_DE_CREDITO, ...CONCEPTOS_DE_DEBITO],
    description: `Crédito: ${CONCEPTOS_DE_CREDITO.join(', ')}. Débito: ${CONCEPTOS_DE_DEBITO.join(', ')}. anulacion devuelve toda la factura y no lleva líneas.`,
  })
  readonly concepto!: string;

  @ApiProperty({ example: 'El cliente devolvió una gaseosa', description: 'De 5 a 200 letras: por qué se corrige. Va a la DIAN.' })
  readonly motivo!: string;

  @ApiPropertyOptional({ type: [LineaDeNotaPedida], description: 'De 1 a 100 líneas de la factura, o de 1 a 20 cargos. Vacío en la anulación.' })
  readonly lineas?: LineaDeNotaPedida[];
}
