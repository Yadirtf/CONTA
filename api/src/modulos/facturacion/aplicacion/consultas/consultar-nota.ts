import type { ContextoDeMiembro, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { exigirPermiso, Permiso } from '../../../../compartido/dominio/index.js';
import { estadoDeLaVenta, type EstadoDeLaVenta, type NotaDeAjuste } from '../../dominio/index.js';
import { notaNoEncontrada } from '../notas/errores-de-nota.js';
import type { RepositoriosDeNota } from '../puertos/repositorios-de-nota.js';
import { FALLAS_PARA_DEMORA } from '../ventas/falla-de-emision.js';

export interface NotaConEstado {
  readonly nota: NotaDeAjuste;
  readonly estado: EstadoDeLaVenta;
  /** Por qué la DIAN no la aceptó, si la rechazó. */
  readonly motivos: readonly string[];
  /** true si la nota todavía no sale porque su emisión falló varias veces seguidas (se sigue intentando). */
  readonly demorada: boolean;
}

/** HU-06.03: una nota con su estado ante la DIAN. Solo quien puede hacer notas puede verlas. */
export class ConsultarNota {
  constructor(private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeNota>) {}

  ejecutar(contexto: ContextoDeMiembro, notaId: string): Promise<NotaConEstado> {
    exigirPermiso(contexto.rol, Permiso.AnularDocumentos);
    return this.unidadDeTrabajo.ejecutar(contexto, async ({ notas, emisiones }) => {
      const nota = await notas.conId(notaId);
      if (!nota) throw notaNoEncontrada();
      const envio = await notas.envioDe(notaId);
      const estado = estadoDeLaVenta(envio?.estado ?? null);
      const motivos = estado === 'rechazada' ? (envio?.respuesta?.mensajes ?? []) : [];
      const fallas = envio ? null : await emisiones.fallasDe(notaId);
      return { nota, estado, motivos, demorada: (fallas?.intentos ?? 0) >= FALLAS_PARA_DEMORA };
    });
  }
}
