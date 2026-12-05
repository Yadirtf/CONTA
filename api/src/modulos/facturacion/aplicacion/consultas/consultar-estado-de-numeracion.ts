import type { ContextoDeMiembro, Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import { type EstadoDeLaClase, estadoDeLaNumeracion, MomentoDeEmision } from '../../dominio/index.js';
import type { ResolucionesGuardadas } from '../puertos/repositorios-de-configuracion.js';

export interface RepositoriosDeNumeracion {
  readonly resoluciones: ResolucionesGuardadas;
}

/**
 * HU-06.07: cuántos números y cuánta vigencia le quedan a cada clase de documento, para el dueño y el contador
 * (Permiso.VerInformes: en Colombia el contador suele pedir la resolución). Se calcula al momento; no lleva secretos
 * (ni la clave técnica), así que no pide la verificación reciente de la configuración DIAN. El cajero no lo ve.
 */
export class ConsultarEstadoDeNumeracion {
  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeNumeracion>,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(contexto: ContextoDeMiembro): Promise<EstadoDeLaClase[]> {
    exigirPermiso(contexto.rol, Permiso.VerInformes);
    const hoy = MomentoDeEmision.desde(this.reloj.ahora()).fecha;
    const resoluciones = await this.unidadDeTrabajo.ejecutar(contexto, ({ resoluciones }) => resoluciones.listar());
    return estadoDeLaNumeracion(resoluciones, hoy);
  }
}
