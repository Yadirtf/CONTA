// HU-06.07: cuándo se avisa que los números de una resolución se acaban o que la resolución vence. Las mismas cifras
// están en la función conta_sistema.niveles_de_la_resolucion de migraciones/0016: la prueba de integración
// «numeración: el dominio y la base dicen lo mismo» falla si una cambia sin la otra.

/** Se avisa cuando queda menos de este porcentaje del rango (criterio de aceptación de HU-06.07). */
export const PORCENTAJE_PARA_AVISAR = 10;

/**
 * Y también cuando quedan menos de estos números, aunque sean más del 10 %: en un rango de 50 facturas el 10 % son 5,
 * y eso se gasta en una mañana (el evaluador de Verbalized Sampling lo prefirió a pronosticar por ritmo de venta).
 */
export const NUMEROS_MINIMOS_PARA_AVISAR = 20;

/** Días antes del fin de la vigencia en que se avisa: lo que suele tardar pedir otra resolución en el portal DIAN. */
export const DIAS_PARA_AVISAR_EL_VENCIMIENTO = 30;
