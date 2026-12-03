import { IdUsuario } from '../../../../compartido/dominio/index.js';
import type { CelularesDePersonas } from '../../../identidad/index.js';
import type { CelularesDeQuienVende } from '../../aplicacion/puertos/celulares-de-quien-vende.js';

/** Quién cobró cada serie sin internet (HU-06.05), por la API pública del módulo de identidad. */
export class CelularesConIdentidad implements CelularesDeQuienVende {
  constructor(private readonly celulares: Pick<CelularesDePersonas, 'ejecutar'>) {}

  de(usuarioIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return this.celulares.ejecutar(usuarioIds.map((id) => IdUsuario.de(id)));
  }
}
