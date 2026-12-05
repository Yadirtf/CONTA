import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ListarAlertasDeNumeracion } from '../../aplicacion/consultas/listar-alertas-de-numeracion.js';
import { ListarAlertasRecientes } from '../../aplicacion/consultas/listar-alertas-recientes.js';
import type { AlertaDeNumeracionReciente } from '../../aplicacion/puertos/alertas-de-numeracion.js';
import type { AlertaReciente } from '../../aplicacion/puertos/avisos-de-alertas.js';
import { GuardaDeTrabajosInternos } from './guarda-de-trabajos-internos.js';

/** Lo que devuelve el endpoint por alerta: ids, nivel y horas ISO. Sin datos de negocio. */
interface AlertaRespuesta {
  readonly empresaId: string;
  readonly envioId: string;
  readonly nivel: string;
  readonly venceEn: string;
  readonly creadaEn: string;
  readonly avisadaEn: string | null;
  readonly resuelta: boolean;
}

/** HU-06.07: una alerta de rango de numeración. Ids, clase, prefijo, números y horas; sin datos del negocio. */
interface AlertaDeRangoRespuesta {
  readonly empresaId: string;
  readonly resolucionId: string;
  readonly nivel: string;
  readonly clase: string;
  readonly prefijo: string;
  readonly disponibles: number;
  readonly vigenteHasta: string;
  readonly creadaEn: string;
  readonly avisadaEn: string | null;
  readonly resuelta: boolean;
}

/**
 * HU-06.04: las alertas de contingencia recientes de todas las empresas, para soporte, hasta que la consola tenga
 * inicio de sesión (ADR-0013, ADR-0019), y desde HU-06.07 las alertas de rango de la numeración (`rangos`, ADR-0021).
 * Mismo token que los trabajos internos y fuera del contrato OpenAPI.
 */
@ApiExcludeController()
@Controller('interno/alertas')
@UseGuards(GuardaDeTrabajosInternos)
export class AlertasInternasController {
  constructor(
    private readonly listar: ListarAlertasRecientes,
    private readonly listarRangos: ListarAlertasDeNumeracion,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async recientes(@Query('limite') limite?: string): Promise<{ alertas: AlertaRespuesta[]; rangos: AlertaDeRangoRespuesta[] }> {
    const cuantas = /^\d{1,3}$/.test(limite ?? '') ? Number(limite) : undefined;
    const alertas = await this.listar.ejecutar(cuantas);
    const rangos = await this.listarRangos.ejecutar(cuantas);
    return { alertas: alertas.map(respuesta), rangos: rangos.map(respuestaDeRango) };
  }
}

function respuesta(a: AlertaReciente): AlertaRespuesta {
  return {
    empresaId: a.empresaId,
    envioId: a.envioId,
    nivel: a.nivel,
    venceEn: a.venceEn.toISOString(),
    creadaEn: a.creadaEn.toISOString(),
    avisadaEn: a.avisadaEn?.toISOString() ?? null,
    resuelta: a.resuelta,
  };
}

function respuestaDeRango(a: AlertaDeNumeracionReciente): AlertaDeRangoRespuesta {
  return {
    empresaId: a.empresaId,
    resolucionId: a.resolucionId,
    nivel: a.nivel,
    clase: a.clase,
    prefijo: a.prefijo,
    disponibles: a.disponibles,
    vigenteHasta: a.vigenteHasta,
    creadaEn: a.creadaEn.toISOString(),
    avisadaEn: a.avisadaEn?.toISOString() ?? null,
    resuelta: a.resuelta,
  };
}
