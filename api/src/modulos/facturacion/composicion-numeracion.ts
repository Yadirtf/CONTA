import { Logger, type Provider } from '@nestjs/common';
import { RELOJ, type Reloj, type UnidadDeTrabajo } from '../../compartido/aplicacion/index.js';
import { BaseDeDatos } from '../../compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { VigilarNumeracion } from './aplicacion/comandos/vigilar-numeracion.js';
import {
  ConsultarEstadoDeNumeracion,
  type RepositoriosDeNumeracion,
} from './aplicacion/consultas/consultar-estado-de-numeracion.js';
import { ListarAlertasDeNumeracion } from './aplicacion/consultas/listar-alertas-de-numeracion.js';
import { ALERTAS_DE_NUMERACION, type AlertasDeNumeracion } from './aplicacion/puertos/alertas-de-numeracion.js';
import { ENVIADOR_DE_CORREO, type EnviadorDeCorreo } from './aplicacion/puertos/enviador-de-correo.js';
import { correoDeAlertasDesde } from './infraestructura/correo/configuracion-de-alertas.js';
import { configuracionDeCorreoDesde } from './infraestructura/correo/configuracion-de-correo.js';
import { ResolucionesPostgres } from './infraestructura/persistencia/configuracion/resoluciones-postgres.js';
import { AlertasDeNumeracionPostgres } from './infraestructura/persistencia/numeracion/alertas-de-numeracion-postgres.js';

// Composición de la numeración (HU-06.07, ADR-0021): el dueño y el contador ven el estado calculado al momento; el
// despertador levanta las alertas de rango en la base y las avisa a soporte por correo (CORREO_DE_ALERTAS, el mismo
// destinatario de las alertas de contingencia).

const UNIDAD_DE_TRABAJO_DE_NUMERACION = Symbol('UnidadDeTrabajoDeNumeracion');

export const PROVEEDORES_DE_NUMERACION: Provider[] = [
  {
    provide: UNIDAD_DE_TRABAJO_DE_NUMERACION,
    useFactory: (baseDeDatos: BaseDeDatos): UnidadDeTrabajo<RepositoriosDeNumeracion> =>
      new UnidadDeTrabajoPostgres(baseDeDatos, (ejecutor) => ({ resoluciones: new ResolucionesPostgres(ejecutor) })),
    inject: [BaseDeDatos],
  },
  {
    provide: ConsultarEstadoDeNumeracion,
    useFactory: (uow: UnidadDeTrabajo<RepositoriosDeNumeracion>, reloj: Reloj) => new ConsultarEstadoDeNumeracion(uow, reloj),
    inject: [UNIDAD_DE_TRABAJO_DE_NUMERACION, RELOJ],
  },
  {
    provide: ALERTAS_DE_NUMERACION,
    useFactory: (baseDeDatos: BaseDeDatos) => new AlertasDeNumeracionPostgres(baseDeDatos),
    inject: [BaseDeDatos],
  },
  {
    provide: VigilarNumeracion,
    useFactory: (alertas: AlertasDeNumeracion, enviador: EnviadorDeCorreo) => {
      const registro = new Logger('AlertasDeNumeracion');
      const destinatario = correoDeAlertasDesde(process.env);
      const activo = destinatario !== null && configuracionDeCorreoDesde(process.env) !== null;
      if (!activo) registro.warn('Sin CORREO_DE_ALERTAS o sin proveedor de correo: las alertas de rango se guardan sin avisar.');
      return new VigilarNumeracion(alertas, enviador, activo ? destinatario : null, (tipo) =>
        registro.warn(`El aviso de las alertas de rango no salió: falla=${tipo}`),
      );
    },
    inject: [ALERTAS_DE_NUMERACION, ENVIADOR_DE_CORREO],
  },
  {
    provide: ListarAlertasDeNumeracion,
    useFactory: (alertas: AlertasDeNumeracion) => new ListarAlertasDeNumeracion(alertas),
    inject: [ALERTAS_DE_NUMERACION],
  },
];
