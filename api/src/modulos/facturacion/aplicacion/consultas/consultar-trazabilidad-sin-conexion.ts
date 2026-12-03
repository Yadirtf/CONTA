import type { ContextoDeMiembro, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import { resumenDeLaSerie, type ResumenDeLaSerie } from '../../dominio/index.js';
import type { CelularesDeQuienVende } from '../puertos/celulares-de-quien-vende.js';
import type { RepositoriosDeVenta } from '../puertos/repositorios-de-venta.js';
import type { VentaSinConexionRecibida } from '../puertos/ventas-sin-conexion.js';

/** Cuántas ventas sin internet se muestran: las recientes, para revisar el día. */
export const VENTAS_SIN_CONEXION_RECIENTES = 100;
/** Cuántas series (persona en un celular) se muestran: las de llegadas más recientes. */
export const SERIES_SIN_CONEXION_A_MOSTRAR = 50;

/** Celular enmascarado de quien cobró; «Persona retirada» si identidad ya no la conoce. */
type ConPersona<T> = T & { readonly persona: string };

export interface CelularConSuSerie extends ResumenDeLaSerie {
  readonly dispositivo: string;
  readonly persona: string;
  readonly ultimaLlegada: Date;
}

export interface TrazabilidadSinConexion {
  readonly celulares: readonly CelularConSuSerie[];
  readonly ventas: readonly ConPersona<Omit<VentaSinConexionRecibida, 'usuarioId'>>[];
}

const DESCONOCIDA = 'Persona retirada';

/**
 * HU-06.05 (ADR-0020): la trazabilidad de las ventas hechas sin internet para el dueño y el contador
 * (Permiso.VerInformes): cada recibo provisional con su factura, quién lo cobró y sus horas, y los saltos y llegadas
 * fuera de orden de la serie de cada persona en cada celular.
 */
export class ConsultarTrazabilidadSinConexion {
  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeVenta>,
    private readonly celulares: CelularesDeQuienVende,
  ) {}

  async ejecutar(contexto: ContextoDeMiembro): Promise<TrazabilidadSinConexion> {
    exigirPermiso(contexto.rol, Permiso.VerInformes);
    const { series, ventas } = await this.unidadDeTrabajo.ejecutar(contexto, async ({ sinConexion }) => ({
      series: await sinConexion.series(SERIES_SIN_CONEXION_A_MOSTRAR),
      ventas: await sinConexion.recientes(VENTAS_SIN_CONEXION_RECIENTES),
    }));
    const personas = await this.celulares.de([...new Set([...series, ...ventas].map((x) => x.usuarioId))]);
    const persona = (usuarioId: string) => personas.get(usuarioId) ?? DESCONOCIDA;
    return {
      celulares: series.map(({ usuarioId, dispositivo, secuencias, ultimaLlegada }) => ({
        dispositivo,
        persona: persona(usuarioId),
        ultimaLlegada,
        ...resumenDeLaSerie(secuencias),
      })),
      ventas: ventas.map(({ usuarioId, ...venta }) => ({ ...venta, persona: persona(usuarioId) })),
    };
  }
}
