import type { ClaseDeDocumento, NivelDeNumeracion } from '../../dominio/index.js';

/** Qué alerta: una resolución de una empresa en un nivel. Solo ids (ADR-0021). */
export interface ClaveDeAlertaDeNumeracion {
  readonly empresaId: string;
  readonly resolucionId: string;
  readonly nivel: NivelDeNumeracion;
}

/** Lo que lleva el aviso a soporte: ids, clase, prefijo y números. Nunca la razón social ni la clave técnica. */
export interface AvisoDeNumeracion extends ClaveDeAlertaDeNumeracion {
  readonly clase: ClaseDeDocumento;
  readonly prefijo: string;
  readonly numeroDeResolucion: string;
  readonly disponibles: number;
  /** AAAA-MM-DD */
  readonly vigenteHasta: string;
}

/** Una alerta para el endpoint interno de soporte, avisada o no. */
export interface AlertaDeNumeracionReciente extends ClaveDeAlertaDeNumeracion {
  readonly clase: ClaseDeDocumento;
  readonly prefijo: string;
  readonly disponibles: number;
  readonly vigenteHasta: string;
  readonly creadaEn: Date;
  readonly avisadaEn: Date | null;
  /** La empresa ya cargó otra resolución de la clase, con números y sin vencer, después de la alerta. */
  readonly resuelta: boolean;
}

/**
 * HU-06.07: las alertas de numeración de todas las empresas. La API no las escribe: la base las levanta, las aparta y
 * las cierra con sus propias reglas (migración 0016), así que este puerto solo pide.
 */
export interface AlertasDeNumeracion {
  /** Levanta las alertas que falten según el estado de cada resolución hoy. Devuelve cuántas son nuevas. */
  levantar(limite: number): Promise<number>;
  /** Aparta 5 minutos las alertas cuyo aviso ya toca, para que nadie más las avise. */
  reservarAvisos(limite: number): Promise<AvisoDeNumeracion[]>;
  /** Avisadas si el correo salió; si no, un intento más con espera. Solo las que siguen apartadas. */
  cerrarAvisos(avisos: readonly ClaveDeAlertaDeNumeracion[], salio: boolean): Promise<number>;
  recientes(limite: number): Promise<AlertaDeNumeracionReciente[]>;
}

export const ALERTAS_DE_NUMERACION = Symbol('AlertasDeNumeracion');
