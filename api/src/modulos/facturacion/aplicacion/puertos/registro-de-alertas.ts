import type { NivelDeContingencia } from '../../dominio/index.js';

/** Los niveles que alertan: «en-plazo» no. */
export type NivelDeAlerta = Exclude<NivelDeContingencia, 'en-plazo'>;

/** HU-06.04: un documento que se acerca al plazo legal de contingencia, o lo pasó, sin llegar a la DIAN. */
export interface AlertaDeContingencia {
  readonly envioId: string;
  readonly nivel: NivelDeAlerta;
  readonly venceEn: Date;
}

/** Dentro de la transacción de la empresa del envío. Una alerta por envío y nivel: repetirla no hace nada. */
export interface RegistroDeAlertas {
  /** true si la alerta es nueva (hay que avisarla); false si ya estaba. */
  levantar(alerta: AlertaDeContingencia): Promise<boolean>;
}
