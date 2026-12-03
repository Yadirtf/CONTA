import { Controller, Get, Header, UseFilters, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ContextoDeMiembro } from '../../../../../compartido/aplicacion/index.js';
import { Permiso } from '../../../../../compartido/dominio/index.js';
import { EmpresaDeLaPeticion, GuardaDeEmpresa, Requiere } from '../../../../../compartido/presentacion/empresa/index.js';
import { ConsultarTrazabilidadSinConexion } from '../../../aplicacion/consultas/consultar-trazabilidad-sin-conexion.js';
import { respuestaDeTrazabilidad, TrazabilidadSinConexionRespuesta } from './respuesta-trazabilidad-sin-conexion.js';
import { TraductorDeErroresDeVentas } from './traductor-de-errores-de-ventas.js';

/**
 * HU-06.05 (ADR-0020): trazabilidad de las ventas hechas sin internet. Ruta aparte de /ventas/:id para que no se
 * confunda con el id de una venta. Solo dueño y contador (Permiso.VerInformes).
 */
@ApiTags('ventas')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Empresa', required: true, description: 'Id de la empresa en la que se trabaja.' })
@ApiForbiddenResponse({ description: 'El rol no tiene el permiso (permiso.denegado: «No tienes permiso»).' })
@Controller('ventas-sin-conexion')
@UseGuards(GuardaDeEmpresa)
@UseFilters(TraductorDeErroresDeVentas)
export class VentasSinConexionController {
  constructor(private readonly consultar: ConsultarTrazabilidadSinConexion) {}

  @Get()
  @Requiere(Permiso.VerInformes)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Cada recibo provisional con su factura y sus horas, y los saltos de la serie de cada celular.' })
  @ApiOkResponse({ type: TrazabilidadSinConexionRespuesta })
  async obtener(@EmpresaDeLaPeticion() miembro: ContextoDeMiembro): Promise<TrazabilidadSinConexionRespuesta> {
    return respuestaDeTrazabilidad(await this.consultar.ejecutar(miembro));
  }
}
