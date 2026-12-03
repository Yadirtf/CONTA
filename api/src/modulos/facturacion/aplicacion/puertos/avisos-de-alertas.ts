import type { IdEmpresa } from '../../../../compartido/dominio/index.js';
import type { NivelDeAlerta } from './registro-de-alertas.js';

/** Una alerta por avisar, de cualquier empresa: solo ids (ADR-0019). */
export interface AlertaPorAvisar {
  readonly empresaId: IdEmpresa;
  readonly envioId: string;
  readonly nivel: NivelDeAlerta;
}

/** Lee, de todas las empresas, las alertas cuyo aviso ya toca. No escribe nada. */
export interface FuenteDeAlertasPorAvisar {
  tomarVencidas(limite: number): Promise<AlertaPorAvisar[]>;
}

/** Lo que el aviso necesita de una alerta, leído en la transacción de su empresa (con RLS). */
export interface AlertaGuardada {
  readonly numeroDelDocumento: string;
  readonly venceEn: Date;
  readonly intentosDeAviso: number;
}

/** El aviso de las alertas dentro de la transacción de la empresa. */
export interface RepositorioDeAvisos {
  /**
   * Toma la alerta hasta `hasta` si sigue sin avisar y ya le toca: dos procesadores a la vez no la avisan dos veces
   * (hallazgo B2). null si no le toca, ya se avisó u otro la tomó.
   */
  reservar(envioId: string, nivel: NivelDeAlerta, hasta: Date): Promise<AlertaGuardada | null>;
  /** Marca la alerta avisada si nadie lo hizo antes; false si otro procesador ya la avisó. */
  marcarAvisada(envioId: string, nivel: NivelDeAlerta, ahora: Date): Promise<boolean>;
  /** El correo no salió: suma el intento y deja el siguiente para `proximo`. */
  aplazar(envioId: string, nivel: NivelDeAlerta, intentos: number, proximo: Date): Promise<void>;
}

export interface RepositoriosDeAvisos {
  readonly avisos: RepositorioDeAvisos;
}

/** Una alerta para el endpoint interno: ids, nivel y horas, sin datos de negocio. */
export interface AlertaReciente {
  readonly empresaId: string;
  readonly envioId: string;
  readonly nivel: NivelDeAlerta;
  readonly venceEn: Date;
  readonly creadaEn: Date;
  readonly avisadaEn: Date | null;
  /** true si el documento ya tuvo respuesta de la DIAN después de la alerta. */
  readonly resuelta: boolean;
}

export interface ConsultaDeAlertasRecientes {
  recientes(limite: number): Promise<AlertaReciente[]>;
}

export const FUENTE_DE_ALERTAS_POR_AVISAR = Symbol('FuenteDeAlertasPorAvisar');
export const CONSULTA_DE_ALERTAS_RECIENTES = Symbol('ConsultaDeAlertasRecientes');
