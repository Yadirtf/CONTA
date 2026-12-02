import type { ContextoDeMiembro, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import type { ResumenDeNota } from '../puertos/repositorio-de-notas.js';
import type { RepositoriosDeNota } from '../puertos/repositorios-de-nota.js';
import { ventaNoEncontrada } from '../ventas/errores-de-venta.js';

/** HU-06.03: las notas de una venta, para ver qué se corrigió y qué queda. */
export class ListarNotasDeVenta {
  constructor(private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeNota>) {}

  ejecutar(contexto: ContextoDeMiembro, ventaId: string): Promise<ResumenDeNota[]> {
    exigirPermiso(contexto.rol, Permiso.AnularDocumentos);
    return this.unidadDeTrabajo.ejecutar(contexto, async ({ ventas, notas }) => {
      if (!(await ventas.conId(ventaId))) throw ventaNoEncontrada();
      return notas.deVenta(ventaId);
    });
  }
}
