import type { Provider } from '@nestjs/common';
import { RELOJ, type Reloj, type UnidadDeTrabajo } from '../../compartido/aplicacion/index.js';
import { BaseDeDatos } from '../../compartido/infraestructura/persistencia/base-de-datos.js';
import { UnidadDeTrabajoPostgres } from '../../compartido/infraestructura/persistencia/unidad-de-trabajo-postgres.js';
import { ObtenerParaVender } from '../catalogo/index.js';
import { CompletarEmisionesPendientes } from './aplicacion/comandos/completar-emisiones-pendientes.js';
import { EmitirVenta } from './aplicacion/comandos/emitir-venta.js';
import { FirmarDocumentoElectronico } from './aplicacion/comandos/firmar-documento-electronico.js';
import { GenerarXmlFactura } from './aplicacion/comandos/generar-xml-factura.js';
import { RegistrarVenta } from './aplicacion/comandos/registrar-venta.js';
import { SolicitarEnvioDian } from './aplicacion/comandos/solicitar-envio-dian.js';
import { ConsultarVenta } from './aplicacion/consultas/consultar-venta.js';
import { ConsultarTrazabilidadSinConexion } from './aplicacion/consultas/consultar-trazabilidad-sin-conexion.js';
import { CELULARES_DE_QUIEN_VENDE, type CelularesDeQuienVende } from './aplicacion/puertos/celulares-de-quien-vende.js';
import { CelularesConIdentidad } from './infraestructura/identidad/celulares-con-identidad.js';
import { CelularesDePersonas } from '../identidad/index.js';
import { CATALOGO_DE_VENTA, type CatalogoDeVenta } from './aplicacion/puertos/catalogo-de-venta.js';
import { FUENTE_DE_EMISIONES_PENDIENTES, type FuenteDeEmisionesPendientes } from './aplicacion/puertos/cola-de-emisiones.js';
import { DESPERTADOR, type Despertador } from './aplicacion/puertos/cola-de-trabajos.js';
import { PROVEEDOR_DE_ACCESO_DIAN, type ProveedorDeAccesoDian } from './aplicacion/puertos/proveedor-de-acceso-dian.js';
import {
  PROVEEDOR_DE_CONFIGURACION_DIAN,
  type ProveedorDeConfiguracionDian,
} from './aplicacion/puertos/proveedor-de-configuracion-dian.js';
import type { RepositoriosDeVenta } from './aplicacion/puertos/repositorios-de-venta.js';
import { CUSTODIA_DE_SECRETOS, type CustodiaDeSecretos } from './aplicacion/puertos/custodia-de-secretos.js';
import { PreferenciasPostgres } from './infraestructura/persistencia/configuracion/preferencias-postgres.js';
import { CatalogoDeVentaConCatalogo } from './infraestructura/catalogo/catalogo-de-venta-con-catalogo.js';
import { RepositorioDeCorreosPostgres } from './infraestructura/persistencia/correos/repositorio-de-correos-postgres.js';
import { ColaDeEmisionesPostgres } from './infraestructura/persistencia/ventas/cola-de-emisiones-postgres.js';
import { EmisionesPendientesPostgres } from './infraestructura/persistencia/ventas/emisiones-pendientes-postgres.js';
import { NumeracionPostgres } from './infraestructura/persistencia/ventas/numeracion-postgres.js';
import { RepositorioDeVentasPostgres } from './infraestructura/persistencia/ventas/repositorio-de-ventas-postgres.js';
import { VentasSinConexionPostgres } from './infraestructura/persistencia/ventas/ventas-sin-conexion-postgres.js';

// Composición de las ventas (HU-06.01): une los puertos con sus adaptadores. El catálogo entra por su API pública;
// la configuración DIAN la carga el dueño (HU-07.04, composicion-configuracion-dian.ts).

export const UNIDAD_DE_TRABAJO_DE_VENTAS = Symbol('UnidadDeTrabajoDeVentas');
export type DeVentas = UnidadDeTrabajo<RepositoriosDeVenta>;

export const PROVEEDORES_DE_VENTAS: Provider[] = [
  {
    provide: UNIDAD_DE_TRABAJO_DE_VENTAS,
    useFactory: (baseDeDatos: BaseDeDatos, custodia: CustodiaDeSecretos): DeVentas =>
      new UnidadDeTrabajoPostgres(baseDeDatos, (ejecutor) => ({
        ventas: new RepositorioDeVentasPostgres(ejecutor),
        numeracion: new NumeracionPostgres(ejecutor, custodia),
        emisiones: new ColaDeEmisionesPostgres(ejecutor),
        correos: new RepositorioDeCorreosPostgres(ejecutor),
        preferencias: new PreferenciasPostgres(ejecutor),
        sinConexion: new VentasSinConexionPostgres(ejecutor),
      })),
    inject: [BaseDeDatos, CUSTODIA_DE_SECRETOS],
  },
  {
    provide: CATALOGO_DE_VENTA,
    useFactory: (obtener: ObtenerParaVender) => new CatalogoDeVentaConCatalogo(obtener),
    inject: [ObtenerParaVender],
  },
  {
    provide: FUENTE_DE_EMISIONES_PENDIENTES,
    useFactory: (baseDeDatos: BaseDeDatos) => new EmisionesPendientesPostgres(baseDeDatos),
    inject: [BaseDeDatos],
  },
  {
    provide: EmitirVenta,
    useFactory: (
      uow: DeVentas,
      configuracion: ProveedorDeConfiguracionDian,
      acceso: ProveedorDeAccesoDian,
      generar: GenerarXmlFactura,
      firmar: FirmarDocumentoElectronico,
      solicitar: SolicitarEnvioDian,
      reloj: Reloj,
    ) => new EmitirVenta(uow, configuracion, acceso, generar, firmar, solicitar, reloj),
    inject: [
      UNIDAD_DE_TRABAJO_DE_VENTAS,
      PROVEEDOR_DE_CONFIGURACION_DIAN,
      PROVEEDOR_DE_ACCESO_DIAN,
      GenerarXmlFactura,
      FirmarDocumentoElectronico,
      SolicitarEnvioDian,
      RELOJ,
    ],
  },
  {
    provide: RegistrarVenta,
    useFactory: (
      uow: DeVentas,
      catalogo: CatalogoDeVenta,
      configuracion: ProveedorDeConfiguracionDian,
      emitir: EmitirVenta,
      reloj: Reloj,
      despertador: Despertador,
    ) => new RegistrarVenta(uow, catalogo, configuracion, emitir, reloj, despertador),
    inject: [UNIDAD_DE_TRABAJO_DE_VENTAS, CATALOGO_DE_VENTA, PROVEEDOR_DE_CONFIGURACION_DIAN, EmitirVenta, RELOJ, DESPERTADOR],
  },
  {
    provide: CompletarEmisionesPendientes,
    useFactory: (fuente: FuenteDeEmisionesPendientes, emitir: EmitirVenta, reloj: Reloj) =>
      new CompletarEmisionesPendientes(fuente, emitir, reloj),
    inject: [FUENTE_DE_EMISIONES_PENDIENTES, EmitirVenta, RELOJ],
  },
  { provide: ConsultarVenta, useFactory: (uow: DeVentas) => new ConsultarVenta(uow), inject: [UNIDAD_DE_TRABAJO_DE_VENTAS] },
  {
    provide: ConsultarTrazabilidadSinConexion,
    useFactory: (uow: DeVentas, celulares: CelularesDeQuienVende) => new ConsultarTrazabilidadSinConexion(uow, celulares),
    inject: [UNIDAD_DE_TRABAJO_DE_VENTAS, CELULARES_DE_QUIEN_VENDE],
  },
  // Quién cobró cada serie sin internet: identidad lo dice por su API pública (HU-06.05).
  {
    provide: CELULARES_DE_QUIEN_VENDE,
    useFactory: (celulares: CelularesDePersonas): CelularesDeQuienVende => new CelularesConIdentidad(celulares),
    inject: [CelularesDePersonas],
  },
];
