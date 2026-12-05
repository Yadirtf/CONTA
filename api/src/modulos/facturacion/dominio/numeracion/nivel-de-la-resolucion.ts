import { DIAS_PARA_AVISAR_EL_VENCIMIENTO, NUMEROS_MINIMOS_PARA_AVISAR, PORCENTAJE_PARA_AVISAR } from './umbrales-de-numeracion.js';

/**
 * Lo que puede pasarle a una resolución (HU-06.07):
 * - por-agotarse: quedan menos del 10 % de sus números, o menos de 20.
 * - por-vencer: su vigencia termina en 30 días o menos.
 * - agotada: ya no le quedan números.
 * - vencida: pasó su vigencia.
 */
export const NIVELES_DE_NUMERACION = ['por-agotarse', 'por-vencer', 'agotada', 'vencida'] as const;
export type NivelDeNumeracion = (typeof NIVELES_DE_NUMERACION)[number];

export function esNivelDeNumeracion(texto: string): texto is NivelDeNumeracion {
  return (NIVELES_DE_NUMERACION as readonly string[]).includes(texto);
}

/** Lo que el nivel necesita de una resolución guardada. */
export interface RangoEnUso {
  readonly desde: number;
  readonly hasta: number;
  /** El próximo número que se usará; pasa de `hasta` cuando se agotó. */
  readonly siguiente: number;
  /** AAAA-MM-DD */
  readonly vigenteHasta: string;
}

export interface SaldoDelRango {
  readonly disponibles: number;
  readonly total: number;
  /** Días que le quedan de vigencia contando hoy como 0; negativo si ya venció. */
  readonly diasDeVigencia: number;
  /** Todo lo que le pasa, del más grave al menos grave. Vacío: está al día. */
  readonly niveles: readonly NivelDeNumeracion[];
}

const DIA_MS = 24 * 60 * 60 * 1000;

/** Cuántos números quedan, cuántos días de vigencia y qué avisos le tocan, con la fecha de hoy en Colombia. */
export function saldoDelRango(rango: RangoEnUso, hoy: string): SaldoDelRango {
  const total = rango.hasta - rango.desde + 1;
  const disponibles = Math.max(0, Math.min(total, rango.hasta - rango.siguiente + 1));
  // Dos medianoches UTC: la resta es un número exacto de días.
  const diasDeVigencia = (Date.parse(`${rango.vigenteHasta}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / DIA_MS;
  const niveles: NivelDeNumeracion[] = [];
  if (diasDeVigencia < 0) niveles.push('vencida');
  if (disponibles === 0) niveles.push('agotada');
  if (disponibles > 0 && (menosDelPorcentaje(disponibles, total) || disponibles < NUMEROS_MINIMOS_PARA_AVISAR)) {
    niveles.push('por-agotarse');
  }
  if (diasDeVigencia >= 0 && diasDeVigencia <= DIAS_PARA_AVISAR_EL_VENCIMIENTO) niveles.push('por-vencer');
  return { disponibles, total, diasDeVigencia, niveles };
}

/** «Menos del 10 %» como disponibles × 100 < total × 10, en enteros grandes: un rango puede llegar a 2^53 − 1. */
function menosDelPorcentaje(disponibles: number, total: number): boolean {
  return BigInt(disponibles) * 100n < BigInt(total) * BigInt(PORCENTAJE_PARA_AVISAR);
}
