import { Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Post, Res, UseFilters, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { ContextoDeMiembro } from '../../../../../compartido/aplicacion/index.js';
import { Permiso } from '../../../../../compartido/dominio/index.js';
import { EmpresaDeLaPeticion, GuardaDeEmpresa, Requiere } from '../../../../../compartido/presentacion/empresa/index.js';
import { RegistrarNota } from '../../../aplicacion/comandos/registrar-nota.js';
import { ConsultarNota } from '../../../aplicacion/consultas/consultar-nota.js';
import { ListarNotasDeVenta } from '../../../aplicacion/consultas/listar-notas-de-venta.js';
import { NuevaNota } from './cuerpo-de-nota.js';
import { pedidoDeNotaDe } from './lectura-de-nota.js';
import { respuestaDeNota, respuestaDeNotaEnLista, RespuestaNota } from './respuesta-nota.js';
import { TraductorDeErroresDeNotas } from './traductor-de-errores-de-notas.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface RespuestaConEstado {
  status(codigo: number): unknown;
}

// Un id que no es UUID no puede existir: 404, igual que el de otra empresa (no se distingue).
function exigirUuid(id: string, codigo: 'venta.no-encontrada' | 'nota.no-encontrada'): void {
  if (!UUID.test(id)) {
    throw new NotFoundException({ codigo, mensaje: codigo === 'venta.no-encontrada' ? 'No encontramos esa venta' : 'No encontramos esa nota' });
  }
}

/**
 * Notas crédito y débito sobre las facturas de la empresa elegida en X-Empresa (HU-06.03). Solo dueño y contador
 * (Permiso.AnularDocumentos). La respuesta llega con la nota guardada y numerada; el envío a la DIAN sigue solo.
 */
@ApiTags('notas')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Empresa', required: true, description: 'Id de la empresa en la que se trabaja.' })
@ApiForbiddenResponse({ description: 'El rol no tiene el permiso (permiso.denegado: «No tienes permiso»).' })
@Controller()
@UseGuards(GuardaDeEmpresa)
@UseFilters(TraductorDeErroresDeNotas)
export class NotasController {
  constructor(
    private readonly registrarNota: RegistrarNota,
    private readonly consultarNota: ConsultarNota,
    private readonly listarNotasDeVenta: ListarNotasDeVenta,
  ) {}

  @Post('ventas/:ventaId/notas')
  @Requiere(Permiso.AnularDocumentos)
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Corrige una factura aceptada con una nota crédito o débito. Repetir el mismo id con lo mismo devuelve la guardada (200).',
  })
  @ApiBody({ type: NuevaNota })
  @ApiCreatedResponse({ type: RespuestaNota, description: 'Guardada con su número; la nota va a la DIAN.' })
  @ApiOkResponse({ type: RespuestaNota, description: 'Ya existía con ese id y ese pedido: la guardada, sin cambios.' })
  @ApiNotFoundResponse({ description: 'No es una venta de este negocio (venta.no-encontrada).' })
  @ApiConflictResponse({
    description:
      'El id es de otra nota (nota.id-en-uso), la venta salió con tiquete POS (nota.solo-facturas), la DIAN no ha aprobado la factura (nota.factura-no-aceptada), ya tiene notas y se pidió anular (nota.factura-con-notas) o llegó al máximo (nota.limite-por-factura).',
  })
  @ApiUnprocessableEntityResponse({ description: 'Lo pedido pasa de lo que queda por corregir de la factura.' })
  @ApiTooManyRequestsResponse({ description: 'Tope de notas del día de la empresa o de la persona.' })
  async crear(
    @EmpresaDeLaPeticion() miembro: ContextoDeMiembro,
    @Param('ventaId') ventaId: string,
    @Body() cuerpo: unknown,
    @Res({ passthrough: true }) respuesta: RespuestaConEstado,
  ): Promise<RespuestaNota> {
    exigirUuid(ventaId, 'venta.no-encontrada');
    const { notaId, nueva } = await this.registrarNota.ejecutar(miembro, pedidoDeNotaDe(ventaId, cuerpo));
    respuesta.status(nueva ? 201 : 200);
    return respuestaDeNota(await this.consultarNota.ejecutar(miembro, notaId));
  }

  @Get('ventas/:ventaId/notas')
  @Requiere(Permiso.AnularDocumentos)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Las notas de una venta, de la más vieja a la más nueva.' })
  @ApiOkResponse({ type: [RespuestaNota] })
  @ApiNotFoundResponse({ description: 'No es una venta de este negocio (venta.no-encontrada).' })
  async listar(@EmpresaDeLaPeticion() miembro: ContextoDeMiembro, @Param('ventaId') ventaId: string): Promise<RespuestaNota[]> {
    exigirUuid(ventaId, 'venta.no-encontrada');
    return (await this.listarNotasDeVenta.ejecutar(miembro, ventaId)).map(respuestaDeNotaEnLista);
  }

  @Get('notas/:id')
  @Requiere(Permiso.AnularDocumentos)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Una nota con su estado ante la DIAN, en palabras del modo simple.' })
  @ApiOkResponse({ type: RespuestaNota })
  @ApiNotFoundResponse({ description: 'No es una nota de este negocio (nota.no-encontrada).' })
  async obtener(@EmpresaDeLaPeticion() miembro: ContextoDeMiembro, @Param('id') id: string): Promise<RespuestaNota> {
    exigirUuid(id, 'nota.no-encontrada');
    return respuestaDeNota(await this.consultarNota.ejecutar(miembro, id));
  }
}
