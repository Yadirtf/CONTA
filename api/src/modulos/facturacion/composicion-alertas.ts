import { Logger, type Provider } from '@nestjs/common';
import { RELOJ, type Reloj, type UnidadDeTrabajo } from '../../compartido/aplicacion/index.js';
import { BaseDeDatos } from '../../compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { AvisarAlertaDeContingencia } from './aplicacion/comandos/avisar-alerta-de-contingencia.js';
import { AvisarAlertasPendientes } from './aplicacion/comandos/avisar-alertas-pendientes.js';
import { ListarAlertasRecientes } from './aplicacion/consultas/listar-alertas-recientes.js';
import {
  CONSULTA_DE_ALERTAS_RECIENTES,
  FUENTE_DE_ALERTAS_POR_AVISAR,
  type ConsultaDeAlertasRecientes,
  type FuenteDeAlertasPorAvisar,
  type RepositoriosDeAvisos,
} from './aplicacion/puertos/avisos-de-alertas.js';
import { ENVIADOR_DE_CORREO, type EnviadorDeCorreo } from './aplicacion/puertos/enviador-de-correo.js';
import { configuracionDeCorreoDesde } from './infraestructura/correo/configuracion-de-correo.js';
import { correoDeAlertasDesde } from './infraestructura/correo/configuracion-de-alertas.js';
import { AlertasDeTodasLasEmpresasPostgres } from './infraestructura/persistencia/alertas/alertas-de-todas-las-empresas-postgres.js';
import { AvisosDeAlertasPostgres } from './infraestructura/persistencia/alertas/avisos-de-alertas-postgres.js';

// Composición de las alertas de contingencia (HU-06.04, ADR-0019): el procesador del envío las levanta; aquí se
// avisan a soporte por correo (CORREO_DE_ALERTAS, por el mismo proveedor de HU-06.08) y se listan para el endpoint interno.

const UNIDAD_DE_TRABAJO_DE_AVISOS = Symbol('UnidadDeTrabajoDeAvisos');
const DESTINATARIO = correoDeAlertasDesde(process.env);

export const PROVEEDORES_DE_ALERTAS: Provider[] = [
  {
    provide: UNIDAD_DE_TRABAJO_DE_AVISOS,
    useFactory: (baseDeDatos: BaseDeDatos): UnidadDeTrabajo<RepositoriosDeAvisos> =>
      new UnidadDeTrabajoPostgres(baseDeDatos, (ejecutor) => ({ avisos: new AvisosDeAlertasPostgres(ejecutor) })),
    inject: [BaseDeDatos],
  },
  {
    provide: FUENTE_DE_ALERTAS_POR_AVISAR,
    useFactory: (baseDeDatos: BaseDeDatos) => new AlertasDeTodasLasEmpresasPostgres(baseDeDatos),
    inject: [BaseDeDatos],
  },
  { provide: CONSULTA_DE_ALERTAS_RECIENTES, useExisting: FUENTE_DE_ALERTAS_POR_AVISAR },
  {
    provide: AvisarAlertaDeContingencia,
    useFactory: (uow: UnidadDeTrabajo<RepositoriosDeAvisos>, enviador: EnviadorDeCorreo, reloj: Reloj) =>
      new AvisarAlertaDeContingencia(uow, enviador, DESTINATARIO ?? '', reloj),
    inject: [UNIDAD_DE_TRABAJO_DE_AVISOS, ENVIADOR_DE_CORREO, RELOJ],
  },
  {
    provide: AvisarAlertasPendientes,
    useFactory: (fuente: FuenteDeAlertasPorAvisar, avisar: AvisarAlertaDeContingencia) => {
      const registro = new Logger('AlertasDeContingencia');
      const activo = DESTINATARIO !== null && configuracionDeCorreoDesde(process.env) !== null;
      if (!activo) registro.warn('Sin CORREO_DE_ALERTAS o sin proveedor de correo: las alertas se guardan sin avisar.');
      return new AvisarAlertasPendientes(fuente, avisar, activo, (f) =>
        registro.warn(`El aviso de la alerta no salió: empresa=${f.empresaId} envio=${f.envioId} nivel=${f.nivel} falla=${f.tipo}`),
      );
    },
    inject: [FUENTE_DE_ALERTAS_POR_AVISAR, AvisarAlertaDeContingencia],
  },
  {
    provide: ListarAlertasRecientes,
    useFactory: (consulta: ConsultaDeAlertasRecientes) => new ListarAlertasRecientes(consulta),
    inject: [CONSULTA_DE_ALERTAS_RECIENTES],
  },
];
