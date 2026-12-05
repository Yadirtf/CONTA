import { Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AtenderEnviosDesatendidos } from '../../aplicacion/comandos/atender-envios-desatendidos.js';
import { AvisarAlertasPendientes } from '../../aplicacion/comandos/avisar-alertas-pendientes.js';
import { EnviarCorreosPendientes } from '../../aplicacion/comandos/enviar-correos-pendientes.js';
import { CompletarEmisionesPendientes } from '../../aplicacion/comandos/completar-emisiones-pendientes.js';
import { CompletarNotasPendientes } from '../../aplicacion/comandos/completar-notas-pendientes.js';
import { type ResumenDelLote, ProcesarTrabajosVencidos } from '../../aplicacion/comandos/procesar-trabajos-vencidos.js';
import { type ResumenDeNumeracion, VigilarNumeracion } from '../../aplicacion/comandos/vigilar-numeracion.js';
import { GuardaDeTrabajosInternos } from './guarda-de-trabajos-internos.js';

/**
 * Endpoint interno que recupera los trabajos con la DIAN vencidos (por ejemplo tras reiniciar la API): primero las
 * ventas y las notas que quedaron sin firmar (HU-06.01, HU-06.03), los envíos que nadie atendía, después los envíos, los correos de las facturas aceptadas
 * (HU-06.08), los avisos de las alertas de contingencia (HU-06.04) y al final las alertas de rango de la numeración
 * (HU-06.07).
 * Lo llama el despertador de Cloudflare. No es parte del contrato público: queda fuera de OpenAPI.
 */
@ApiExcludeController()
@Controller('interno/trabajos')
@UseGuards(GuardaDeTrabajosInternos)
export class TrabajosInternosController {
  constructor(
    private readonly completarEmisiones: CompletarEmisionesPendientes,
    private readonly completarNotas: CompletarNotasPendientes,
    private readonly atenderDesatendidos: AtenderEnviosDesatendidos,
    private readonly procesarTrabajosVencidos: ProcesarTrabajosVencidos,
    private readonly enviarCorreos: EnviarCorreosPendientes,
    private readonly avisarAlertas: AvisarAlertasPendientes,
    private readonly vigilarNumeracion: VigilarNumeracion,
  ) {}

  @Post('procesar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async procesar(): Promise<
    ResumenDelLote & {
      emisiones: ResumenDelLote;
      notas: ResumenDelLote;
      desatendidos: ResumenDelLote;
      correos: ResumenDelLote;
      avisos: ResumenDelLote;
      numeracion: ResumenDeNumeracion;
    }
  > {
    const emisiones = await this.completarEmisiones.ejecutar();
    const notas = await this.completarNotas.ejecutar();
    const desatendidos = await this.atenderDesatendidos.ejecutar();
    const envios = await this.procesarTrabajosVencidos.ejecutar();
    const correos = await this.enviarCorreos.ejecutar();
    const avisos = await this.avisarAlertas.ejecutar();
    return { ...envios, emisiones, notas, desatendidos, correos, avisos, numeracion: await this.vigilarNumeracion.ejecutar() };
  }
}
