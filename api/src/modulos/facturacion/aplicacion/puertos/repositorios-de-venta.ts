import type { ColaDeEmisiones } from './cola-de-emisiones.js';
import type { RepositorioDeCorreos } from './repositorio-de-correos.js';
import type { NumeracionDeLaEmpresa } from './numeracion-de-la-empresa.js';
import type { PreferenciasDeFacturacion } from './preferencias-de-facturacion.js';
import type { RepositorioDeVentas } from './repositorio-de-ventas.js';
import type { VentasSinConexion } from './ventas-sin-conexion.js';

/** Lo que una transacción de ventas puede tocar. */
export interface RepositoriosDeVenta {
  readonly ventas: RepositorioDeVentas;
  readonly numeracion: NumeracionDeLaEmpresa;
  readonly emisiones: ColaDeEmisiones;
  readonly correos: RepositorioDeCorreos;
  /** «siempre factura» (HU-07.04). */
  readonly preferencias: Pick<PreferenciasDeFacturacion, 'siempreFactura'>;
  /** Números provisionales de las ventas hechas sin internet (HU-06.05). */
  readonly sinConexion: VentasSinConexion;
}
