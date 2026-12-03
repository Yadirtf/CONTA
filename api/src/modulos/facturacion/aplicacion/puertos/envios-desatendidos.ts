import type { IdEmpresa } from '../../../../compartido/dominio/index.js';

/** Un envío abierto que nadie atiende: sin trabajo en la cola, o pasado de 24 o 48 horas sin su alerta. Solo ids. */
export interface EnvioDesatendido {
  readonly empresaId: IdEmpresa;
  readonly envioId: string;
  readonly sinTrabajo: boolean;
}

/** Lee, de todas las empresas y sin depender de la cola, los envíos desatendidos (hallazgo M1). No escribe nada. */
export interface FuenteDeEnviosDesatendidos {
  tomar(limite: number): Promise<EnvioDesatendido[]>;
}

export const FUENTE_DE_ENVIOS_DESATENDIDOS = Symbol('FuenteDeEnviosDesatendidos');
