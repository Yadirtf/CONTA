import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import { CODIGO_SIN_PERMISO, ErrorDominio } from '../../../../../compartido/dominio/index.js';

/** Estado HTTP de las reglas de la nota que no son de forma; las demás (datos inválidos) responden 400. */
const ESTADOS: Readonly<Record<string, HttpStatus>> = {
  [CODIGO_SIN_PERMISO]: HttpStatus.FORBIDDEN,
  'venta.no-encontrada': HttpStatus.NOT_FOUND,
  'nota.no-encontrada': HttpStatus.NOT_FOUND,
  'nota.id-en-uso': HttpStatus.CONFLICT,
  'nota.solo-facturas': HttpStatus.CONFLICT,
  'nota.factura-no-aceptada': HttpStatus.CONFLICT,
  'nota.factura-con-notas': HttpStatus.CONFLICT,
  'nota.limite-por-factura': HttpStatus.CONFLICT,
  'nota.factura-anulada': HttpStatus.CONFLICT,
  'nota.limite-de-debitos': HttpStatus.CONFLICT,
  'nota.debito-excede': HttpStatus.UNPROCESSABLE_ENTITY,
  'facturacion.no-habilitada': HttpStatus.CONFLICT,
  // Lo pedido pasa del saldo de la factura: es válido en forma, pero no con lo que ya se corrigió.
  'nota.cantidad-excede': HttpStatus.UNPROCESSABLE_ENTITY,
  'nota.valor-excede': HttpStatus.UNPROCESSABLE_ENTITY,
  'nota.linea-no-encontrada': HttpStatus.UNPROCESSABLE_ENTITY,
  'nota.limite-diario': HttpStatus.TOO_MANY_REQUESTS,
};

interface RespuestaHttp {
  status(codigo: number): RespuestaHttp;
  json(cuerpo: unknown): void;
}

/** Traduce los ErrorDominio de las notas a HTTP con un código estable. */
@Catch(ErrorDominio)
export class TraductorDeErroresDeNotas implements ExceptionFilter<ErrorDominio> {
  catch(error: ErrorDominio, host: ArgumentsHost): void {
    host
      .switchToHttp()
      .getResponse<RespuestaHttp>()
      .status(ESTADOS[error.codigo] ?? HttpStatus.BAD_REQUEST)
      .json({ codigo: error.codigo, mensaje: error.message });
  }
}
