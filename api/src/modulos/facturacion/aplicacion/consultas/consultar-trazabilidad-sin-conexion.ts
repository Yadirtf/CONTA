import type { ContextoDeMiembro, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import { resumenDeLaSerie, type ResumenDeLaSerie } from '../../dominio/index.js';
import type { RepositoriosDeVenta } from '../puertos/repositorios-de-venta.js';
import type { VentaSinConexionRecibida } from '../puertos/ventas-sin-conexion.js';

/** Cuántas ventas sin internet se muestran: las recientes, para revisar el día. */
export const VENTAS_SIN_CONEXION_RECIENTES = 100;

export interface CelularConSuSerie extends ResumenDeLaSerie {
  readonly dispositivo: string;
  readonly ultimaLlegada: Date;
}

export interface TrazabilidadSinConexion {
  readonly celulares: readonly CelularConSuSerie[];
  readonly ventas: readonly VentaSinConexionRecibida[];
}

/**
 * HU-06.05 (ADR-0020): la trazabilidad de las ventas hechas sin internet para el dueño y el contador
 * (Permiso.VerInformes): cada recibo provisional con su factura y sus horas, y los saltos de la serie de cada celular.
 */
export class ConsultarTrazabilidadSinConexion {
  constructor(private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeVenta>) {}

  async ejecutar(contexto: ContextoDeMiembro): Promise<TrazabilidadSinConexion> {
    exigirPermiso(contexto.rol, Permiso.VerInformes);
    return this.unidadDeTrabajo.ejecutar(contexto, async ({ sinConexion }) => {
      const series = await sinConexion.series();
      return {
        celulares: series.map(({ dispositivo, secuencias, ultimaLlegada }) => ({
          dispositivo,
          ultimaLlegada,
          ...resumenDeLaSerie(secuencias),
        })),
        ventas: await sinConexion.recientes(VENTAS_SIN_CONEXION_RECIENTES),
      };
    });
  }
}
