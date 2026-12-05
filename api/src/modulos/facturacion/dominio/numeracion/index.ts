// HU-06.07: cuánto le queda a cada resolución de numeración y cuándo avisar.
export { type EstadoDeLaClase, estadoDeLaNumeracion, type ResolucionConSiguiente } from './estado-de-la-numeracion.js';
export {
  esNivelDeNumeracion,
  NIVELES_DE_NUMERACION,
  type NivelDeNumeracion,
  type RangoEnUso,
  saldoDelRango,
  type SaldoDelRango,
} from './nivel-de-la-resolucion.js';
export { DIAS_PARA_AVISAR_EL_VENCIMIENTO, NUMEROS_MINIMOS_PARA_AVISAR, PORCENTAJE_PARA_AVISAR } from './umbrales-de-numeracion.js';
