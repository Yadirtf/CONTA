import type { Provider } from '@nestjs/common';
import { RELOJ, type Reloj, type UnidadDeTrabajo } from '../../compartido/aplicacion/index.js';
import { BaseDeDatos } from '../../compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { CompletarNotasPendientes } from './aplicacion/comandos/completar-notas-pendientes.js';
import { EmitirNota } from './aplicacion/comandos/emitir-nota.js';
import { FirmarDocumentoElectronico } from './aplicacion/comandos/firmar-documento-electronico.js';
import { RegistrarNota } from './aplicacion/comandos/registrar-nota.js';
import { SolicitarEnvioDian } from './aplicacion/comandos/solicitar-envio-dian.js';
import { ConsultarNota } from './aplicacion/consultas/consultar-nota.js';
import { ListarNotasDeVenta } from './aplicacion/consultas/listar-notas-de-venta.js';
import { FUENTE_DE_NOTAS_PENDIENTES, type FuenteDeNotasPendientes } from './aplicacion/puertos/cola-de-emision-de-notas.js';
import { DESPERTADOR, type Despertador } from './aplicacion/puertos/cola-de-trabajos.js';
import {
  GENERADOR_DE_DOCUMENTO_ELECTRONICO,
  type GeneradorDeDocumentoElectronico,
} from './aplicacion/puertos/generador-de-documento-electronico.js';
import { PROVEEDOR_DE_ACCESO_DIAN, type ProveedorDeAccesoDian } from './aplicacion/puertos/proveedor-de-acceso-dian.js';
import {
  PROVEEDOR_DE_CONFIGURACION_DIAN,
  type ProveedorDeConfiguracionDian,
} from './aplicacion/puertos/proveedor-de-configuracion-dian.js';
import type { RepositoriosDeNota } from './aplicacion/puertos/repositorios-de-nota.js';
import { ColaDeEmisionDeNotasPostgres } from './infraestructura/persistencia/notas/cola-de-emision-de-notas-postgres.js';
import { NotasPendientesPostgres } from './infraestructura/persistencia/notas/notas-pendientes-postgres.js';
import { RepositorioDeNotasPostgres } from './infraestructura/persistencia/notas/repositorio-de-notas-postgres.js';
import { SeriesDeNotasPostgres } from './infraestructura/persistencia/notas/series-de-notas-postgres.js';
import { RepositorioDeVentasPostgres } from './infraestructura/persistencia/ventas/repositorio-de-ventas-postgres.js';

// Composición de las notas crédito y débito (HU-06.03): une los puertos con sus adaptadores. Comparte con las ventas
// la configuración DIAN, el firmador y la cola de envíos; la venta que corrige solo se lee.

export const UNIDAD_DE_TRABAJO_DE_NOTAS = Symbol('UnidadDeTrabajoDeNotas');
type DeNotas = UnidadDeTrabajo<RepositoriosDeNota>;

export const PROVEEDORES_DE_NOTAS: Provider[] = [
  {
    provide: UNIDAD_DE_TRABAJO_DE_NOTAS,
    useFactory: (baseDeDatos: BaseDeDatos): DeNotas =>
      new UnidadDeTrabajoPostgres(baseDeDatos, (ejecutor) => ({
        notas: new RepositorioDeNotasPostgres(ejecutor),
        series: new SeriesDeNotasPostgres(ejecutor),
        emisiones: new ColaDeEmisionDeNotasPostgres(ejecutor),
        ventas: new RepositorioDeVentasPostgres(ejecutor),
      })),
    inject: [BaseDeDatos],
  },
  {
    provide: FUENTE_DE_NOTAS_PENDIENTES,
    useFactory: (baseDeDatos: BaseDeDatos) => new NotasPendientesPostgres(baseDeDatos),
    inject: [BaseDeDatos],
  },
  {
    provide: EmitirNota,
    useFactory: (
      uow: DeNotas,
      configuracion: ProveedorDeConfiguracionDian,
      acceso: ProveedorDeAccesoDian,
      generador: GeneradorDeDocumentoElectronico,
      firmar: FirmarDocumentoElectronico,
      solicitar: SolicitarEnvioDian,
      reloj: Reloj,
    ) => new EmitirNota(uow, configuracion, acceso, generador, firmar, solicitar, reloj),
    inject: [
      UNIDAD_DE_TRABAJO_DE_NOTAS,
      PROVEEDOR_DE_CONFIGURACION_DIAN,
      PROVEEDOR_DE_ACCESO_DIAN,
      GENERADOR_DE_DOCUMENTO_ELECTRONICO,
      FirmarDocumentoElectronico,
      SolicitarEnvioDian,
      RELOJ,
    ],
  },
  {
    provide: RegistrarNota,
    useFactory: (uow: DeNotas, configuracion: ProveedorDeConfiguracionDian, emitir: EmitirNota, reloj: Reloj, despertador: Despertador) =>
      new RegistrarNota(uow, configuracion, emitir, reloj, despertador),
    inject: [UNIDAD_DE_TRABAJO_DE_NOTAS, PROVEEDOR_DE_CONFIGURACION_DIAN, EmitirNota, RELOJ, DESPERTADOR],
  },
  {
    provide: CompletarNotasPendientes,
    useFactory: (fuente: FuenteDeNotasPendientes, emitir: EmitirNota, reloj: Reloj) => new CompletarNotasPendientes(fuente, emitir, reloj),
    inject: [FUENTE_DE_NOTAS_PENDIENTES, EmitirNota, RELOJ],
  },
  { provide: ConsultarNota, useFactory: (uow: DeNotas) => new ConsultarNota(uow), inject: [UNIDAD_DE_TRABAJO_DE_NOTAS] },
  { provide: ListarNotasDeVenta, useFactory: (uow: DeNotas) => new ListarNotasDeVenta(uow), inject: [UNIDAD_DE_TRABAJO_DE_NOTAS] },
];
