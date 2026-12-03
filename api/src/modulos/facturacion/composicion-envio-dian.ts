import type { Provider } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { RELOJ, type Reloj, type UnidadDeTrabajo } from '../../compartido/aplicacion/index.js';
import { BaseDeDatos } from '../../compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { CompletarEmisionesPendientes, LOTE_DE_EMISIONES } from './aplicacion/comandos/completar-emisiones-pendientes.js';
import { CompletarNotasPendientes, LOTE_DE_NOTAS } from './aplicacion/comandos/completar-notas-pendientes.js';
import { AtenderEnviosDesatendidos, LOTE_DE_DESATENDIDOS } from './aplicacion/comandos/atender-envios-desatendidos.js';
import { AvisarAlertasPendientes, LOTE_DE_AVISOS } from './aplicacion/comandos/avisar-alertas-pendientes.js';
import { EnviarCorreosPendientes, LOTE_DE_CORREOS } from './aplicacion/comandos/enviar-correos-pendientes.js';
import { ProcesarEnvioDian } from './aplicacion/comandos/procesar-envio-dian.js';
import { LOTE_POR_DEFECTO, ProcesarTrabajosVencidos } from './aplicacion/comandos/procesar-trabajos-vencidos.js';
import { SolicitarEnvioDian } from './aplicacion/comandos/solicitar-envio-dian.js';
import {
  DESPERTADOR,
  FUENTE_DE_TRABAJOS_VENCIDOS,
  type Despertador,
  type FuenteDeTrabajosVencidos,
} from './aplicacion/puertos/cola-de-trabajos.js';
import { FUENTE_DE_ENVIOS_DESATENDIDOS, type FuenteDeEnviosDesatendidos } from './aplicacion/puertos/envios-desatendidos.js';
import { PROVEEDOR_DE_ACCESO_DIAN, type ProveedorDeAccesoDian } from './aplicacion/puertos/proveedor-de-acceso-dian.js';
import type { RepositoriosDeEnvio } from './aplicacion/puertos/repositorios-de-envio.js';
import { SERVICIO_WEB_DIAN, type ServicioWebDian } from './aplicacion/puertos/servicio-web-dian.js';
import { DespertadorEnProceso } from './infraestructura/cola/despertador-en-proceso.js';
import { ServicioWebDianDirecto } from './infraestructura/dian-directa/servicio-web/servicio-web-dian-directo.js';
import { RegistroDeAlertasPostgres } from './infraestructura/persistencia/alertas/registro-de-alertas-postgres.js';
import { avisosDeAceptacionPostgres } from './infraestructura/persistencia/correos/avisos-de-aceptacion-postgres.js';
import { ColaDeTrabajosPostgres } from './infraestructura/persistencia/cola-de-trabajos-postgres.js';
import { RegistroDeIntentosPostgres } from './infraestructura/persistencia/registro-de-intentos-postgres.js';
import { RepositorioDeEnviosPostgres } from './infraestructura/persistencia/repositorio-de-envios-postgres.js';
import { EnviosDesatendidosPostgres } from './infraestructura/persistencia/envios-desatendidos-postgres.js';
import { TrabajosVencidosPostgres } from './infraestructura/persistencia/trabajos-vencidos-postgres.js';

// Composición del envío a la DIAN (HU-02.03, ADR-0008): une los puertos con sus adaptadores.
// La cola es la tabla conta_sistema.cola_envios_dian; el despertador en proceso la atiende y el endpoint
// interno recupera lo pendiente si la API se reinició. HU-06.04 mantuvo la cola en tabla (ADR-0019): el despertador
// recuerda todas las horas pedidas y el procesador levanta las alertas del plazo de contingencia.

export const UNIDAD_DE_TRABAJO_DE_ENVIOS = Symbol('UnidadDeTrabajoDeEnvios');

export const PROVEEDORES_DE_ENVIO_DIAN: Provider[] = [
  {
    provide: UNIDAD_DE_TRABAJO_DE_ENVIOS,
    useFactory: (baseDeDatos: BaseDeDatos): UnidadDeTrabajo<RepositoriosDeEnvio> =>
      new UnidadDeTrabajoPostgres(baseDeDatos, (ejecutor) => ({
        envios: new RepositorioDeEnviosPostgres(ejecutor),
        intentos: new RegistroDeIntentosPostgres(ejecutor),
        cola: new ColaDeTrabajosPostgres(ejecutor),
        avisos: avisosDeAceptacionPostgres(ejecutor),
        alertas: new RegistroDeAlertasPostgres(ejecutor),
      })),
    inject: [BaseDeDatos],
  },
  { provide: SERVICIO_WEB_DIAN, useFactory: (reloj: Reloj) => new ServicioWebDianDirecto(reloj), inject: [RELOJ] },
  {
    provide: FUENTE_DE_TRABAJOS_VENCIDOS,
    useFactory: (baseDeDatos: BaseDeDatos) => new TrabajosVencidosPostgres(baseDeDatos),
    inject: [BaseDeDatos],
  },
  {
    // El despertador necesita al procesador y el procesador al despertador: se resuelve al sonar.
    provide: DESPERTADOR,
    useFactory: (modulo: ModuleRef): Despertador =>
      new DespertadorEnProceso(async () => {
        // Primero termina las ventas sin firmar (HU-06.01), que dejan envíos nuevos en la cola; después los envíos.
        const emisiones = await modulo.get(CompletarEmisionesPendientes).ejecutar();
        // Y las notas sin firmar (HU-06.03), que también dejan envíos nuevos.
        const notas = await modulo.get(CompletarNotasPendientes).ejecutar();
        // HU-06.04: los envíos abiertos que nadie atiende recuperan su trabajo y su alerta antes del lote.
        const desatendidos = await modulo.get(AtenderEnviosDesatendidos).ejecutar();
        const { tomados } = await modulo.get(ProcesarTrabajosVencidos).ejecutar();
        // Al final los correos de las facturas que la DIAN aceptó (HU-06.08).
        const correos = await modulo.get(EnviarCorreosPendientes).ejecutar();
        // Y los avisos a soporte de las alertas de contingencia (HU-06.04).
        const avisos = await modulo.get(AvisarAlertasPendientes).ejecutar();
        // Los correos cuentan solo los que avanzaron: uno que falla siempre no debe hacer sonar el despertador sin parar (N1).
        const correosAvanzados = correos.tomados - correos.conError;
        const avisosAvanzados = avisos.tomados - avisos.conError;
        return {
          lleno: tomados >= LOTE_POR_DEFECTO || emisiones.tomados >= LOTE_DE_EMISIONES ||
            desatendidos.tomados - desatendidos.conError >= LOTE_DE_DESATENDIDOS ||
            notas.tomados >= LOTE_DE_NOTAS || correosAvanzados >= LOTE_DE_CORREOS || avisosAvanzados >= LOTE_DE_AVISOS,
        };
      }),
    inject: [ModuleRef],
  },
  {
    provide: SolicitarEnvioDian,
    useFactory: (uow: UnidadDeTrabajo<RepositoriosDeEnvio>, reloj: Reloj, despertador: Despertador) =>
      new SolicitarEnvioDian(uow, reloj, despertador),
    inject: [UNIDAD_DE_TRABAJO_DE_ENVIOS, RELOJ, DESPERTADOR],
  },
  {
    provide: ProcesarEnvioDian,
    useFactory: (
      uow: UnidadDeTrabajo<RepositoriosDeEnvio>,
      servicio: ServicioWebDian,
      acceso: ProveedorDeAccesoDian,
      reloj: Reloj,
      despertador: Despertador,
    ) => new ProcesarEnvioDian(uow, servicio, acceso, reloj, despertador),
    inject: [UNIDAD_DE_TRABAJO_DE_ENVIOS, SERVICIO_WEB_DIAN, PROVEEDOR_DE_ACCESO_DIAN, RELOJ, DESPERTADOR],
  },
  {
    provide: FUENTE_DE_ENVIOS_DESATENDIDOS,
    useFactory: (baseDeDatos: BaseDeDatos) => new EnviosDesatendidosPostgres(baseDeDatos),
    inject: [BaseDeDatos],
  },
  {
    provide: AtenderEnviosDesatendidos,
    useFactory: (fuente: FuenteDeEnviosDesatendidos, uow: UnidadDeTrabajo<RepositoriosDeEnvio>, reloj: Reloj, despertador: Despertador) =>
      new AtenderEnviosDesatendidos(fuente, uow, reloj, despertador),
    inject: [FUENTE_DE_ENVIOS_DESATENDIDOS, UNIDAD_DE_TRABAJO_DE_ENVIOS, RELOJ, DESPERTADOR],
  },
  {
    provide: ProcesarTrabajosVencidos,
    useFactory: (fuente: FuenteDeTrabajosVencidos, procesar: ProcesarEnvioDian, reloj: Reloj) =>
      new ProcesarTrabajosVencidos(fuente, procesar, reloj),
    inject: [FUENTE_DE_TRABAJOS_VENCIDOS, ProcesarEnvioDian, RELOJ],
  },
];
