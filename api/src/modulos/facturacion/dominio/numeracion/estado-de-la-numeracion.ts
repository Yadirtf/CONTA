import type { ClaseDeDocumento } from '../documentos/clase-de-documento.js';
import type { ResolucionDeNumeracion } from '../entidades/resolucion-de-numeracion.js';
import { type NivelDeNumeracion, saldoDelRango } from './nivel-de-la-resolucion.js';
import { DIAS_PARA_AVISAR_EL_VENCIMIENTO } from './umbrales-de-numeracion.js';

/** Una resolución guardada con su próximo número, en el orden en que se cargó. */
export interface ResolucionConSiguiente {
  readonly id: string;
  readonly resolucion: ResolucionDeNumeracion;
  readonly siguiente: number;
}

/** Cómo va la numeración de una clase de documento (factura o tiquete POS) para el dueño y el contador. */
export interface EstadoDeLaClase {
  readonly clase: ClaseDeDocumento;
  /**
   * La resolución que toma hoy la venta. Si ninguna sirve hoy: la próxima en empezar, si hay una con números, o la
   * de vigencia más larga.
   */
  readonly resolucionId: string;
  readonly prefijo: string;
  readonly numero: string;
  readonly disponibles: number;
  readonly total: number;
  /** AAAA-MM-DD */
  readonly vigenteDesde: string;
  /** AAAA-MM-DD */
  readonly vigenteHasta: string;
  /** true si la venta de hoy puede tomar un número de esta clase. */
  readonly enUso: boolean;
  readonly niveles: readonly NivelDeNumeracion[];
  /**
   * Hay otra resolución de la clase, con números, sin vencer y que empieza a más tardar en 30 días, que seguirá
   * cuando esta se acabe. Una que empieza en 2099 no es relevo (hallazgo B1 de la prueba de ataque).
   */
  readonly conRelevo: boolean;
  /** El dueño tiene que hacer algo: hoy no puede facturar, o se acaba y no cargó la siguiente resolución. */
  readonly atender: boolean;
}

/**
 * HU-06.07: el estado de la numeración de cada clase que la empresa tiene configurada. Escoge la resolución como la
 * escoge la venta (numeracion-postgres.ts: vigente hoy, con números, la de vigencia más reciente y, si empatan, la
 * última cargada). `resoluciones` va en el orden en que se cargaron.
 */
export function estadoDeLaNumeracion(resoluciones: readonly ResolucionConSiguiente[], hoy: string): EstadoDeLaClase[] {
  const clases = [...new Set(resoluciones.map((r) => r.resolucion.clase))].sort();
  return clases.map((clase) => estadoDeLaClase(resoluciones.filter((r) => r.resolucion.clase === clase), clase, hoy));
}

function estadoDeLaClase(deLaClase: readonly ResolucionConSiguiente[], clase: ClaseDeDocumento, hoy: string): EstadoDeLaClase {
  const conSaldo = deLaClase.map((r) => ({ ...r, saldo: saldoDelRango({ ...r.resolucion, siguiente: r.siguiente }, hoy) }));
  const sirveHoy = conSaldo.filter((r) => r.resolucion.vigenteDesde <= hoy && r.saldo.diasDeVigencia >= 0 && r.saldo.disponibles > 0);
  const enUso = ultimaPor(sirveHoy, (r) => r.resolucion.vigenteDesde);
  const proxima = conSaldo.filter((r) => r.resolucion.vigenteDesde > hoy && r.saldo.disponibles > 0);
  const elegida = enUso ?? primeraPor(proxima, (r) => r.resolucion.vigenteDesde) ?? ultimaPor(conSaldo, (r) => r.resolucion.vigenteHasta);
  if (!elegida) throw new Error('Una clase sin resoluciones no tiene estado');
  const limiteDelRelevo = sumarDias(hoy, DIAS_PARA_AVISAR_EL_VENCIMIENTO);
  const conRelevo = conSaldo.some(
    (r) => r.id !== elegida.id && r.saldo.disponibles > 0 && r.saldo.diasDeVigencia >= 0 && r.resolucion.vigenteDesde <= limiteDelRelevo,
  );
  const { resolucion, saldo } = elegida;
  return {
    clase,
    resolucionId: elegida.id,
    prefijo: resolucion.prefijo,
    numero: resolucion.numero,
    disponibles: saldo.disponibles,
    total: saldo.total,
    vigenteDesde: resolucion.vigenteDesde,
    vigenteHasta: resolucion.vigenteHasta,
    enUso: enUso !== undefined,
    niveles: saldo.niveles,
    conRelevo,
    atender: enUso === undefined || (saldo.niveles.length > 0 && !conRelevo),
  };
}

/** La de menor `clave`; si empatan, la primera cargada. */
function primeraPor<T>(lista: readonly T[], clave: (x: T) => string): T | undefined {
  return lista.reduce<T | undefined>((mejor, x) => (!mejor || clave(x) < clave(mejor) ? x : mejor), undefined);
}

/** La de mayor `clave`; si empatan, la última cargada. */
function ultimaPor<T>(lista: readonly T[], clave: (x: T) => string): T | undefined {
  return lista.reduce<T | undefined>((mejor, x) => (!mejor || clave(x) >= clave(mejor) ? x : mejor), undefined);
}

/** AAAA-MM-DD + días, en UTC (solo fechas del calendario). */
function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}
