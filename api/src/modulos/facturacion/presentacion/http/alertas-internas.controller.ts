import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ListarAlertasRecientes } from '../../aplicacion/consultas/listar-alertas-recientes.js';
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

/**
 * HU-06.04: las alertas de contingencia recientes de todas las empresas, para soporte, hasta que la consola tenga
 * inicio de sesión (ADR-0013, ADR-0019). Mismo token que los trabajos internos y fuera del contrato OpenAPI.
 */
@ApiExcludeController()
@Controller('interno/alertas')
@UseGuards(GuardaDeTrabajosInternos)
export class AlertasInternasController {
  constructor(private readonly listar: ListarAlertasRecientes) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async recientes(@Query('limite') limite?: string): Promise<{ alertas: AlertaRespuesta[] }> {
    const alertas = await this.listar.ejecutar(/^\d{1,3}$/.test(limite ?? '') ? Number(limite) : undefined);
    return { alertas: alertas.map(respuesta) };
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
