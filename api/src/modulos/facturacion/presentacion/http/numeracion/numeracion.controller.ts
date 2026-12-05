import { Controller, Get, Header, UseFilters, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ContextoDeMiembro } from '../../../../../compartido/aplicacion/index.js';
import { Permiso } from '../../../../../compartido/dominio/index.js';
import { EmpresaDeLaPeticion, GuardaDeEmpresa, Requiere } from '../../../../../compartido/presentacion/empresa/index.js';
import { ConsultarEstadoDeNumeracion } from '../../../aplicacion/consultas/consultar-estado-de-numeracion.js';
import { TraductorDeErroresDeVentas } from '../ventas/traductor-de-errores-de-ventas.js';
import { EstadoDeNumeracionRespuesta, respuestaDeNumeracion } from './respuesta-numeracion.js';

/** HU-06.07 (ADR-0021): cuántos números y cuánta vigencia les quedan a las resoluciones. Solo dueño y contador. */
@ApiTags('numeracion')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Empresa', required: true, description: 'Id de la empresa en la que se trabaja.' })
@ApiForbiddenResponse({ description: 'El rol no tiene el permiso (permiso.denegado: «No tienes permiso»).' })
@Controller('numeracion')
@UseGuards(GuardaDeEmpresa)
@UseFilters(TraductorDeErroresDeVentas)
export class NumeracionController {
  constructor(private readonly consultar: ConsultarEstadoDeNumeracion) {}

  @Get()
  @Requiere(Permiso.VerInformes)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'El estado de la numeración de cada clase: números que quedan, vigencia y si hay que pedir otra resolución.' })
  @ApiOkResponse({ type: EstadoDeNumeracionRespuesta })
  async obtener(@EmpresaDeLaPeticion() miembro: ContextoDeMiembro): Promise<EstadoDeNumeracionRespuesta> {
    return respuestaDeNumeracion(await this.consultar.ejecutar(miembro));
  }
}
