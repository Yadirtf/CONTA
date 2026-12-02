/** Topes de las notas (HU-06.03): frenan un guion que agote el saldo o llene la cola de la DIAN. */
export const MAXIMO_DE_NOTAS_POR_EMPRESA_AL_DIA = 300;
/** Notas por persona al día, sumando sus empresas (cupo de conta_sistema.cupos_diarios). */
export const MAXIMO_DE_NOTAS_POR_PERSONA_AL_DIA = 300;
/** Notas de una misma factura: más que esto es un error o un abuso, y se corrige con una anulación. */
export const MAXIMO_DE_NOTAS_POR_FACTURA = 50;
/** Cargos de una nota débito. */
export const MAXIMO_DE_CARGOS = 20;
/** Largo del motivo que escribe quien corrige (va a cac:DiscrepancyResponse/cbc:Description). */
export const MOTIVO_MINIMO = 5;
export const MOTIVO_MAXIMO = 200;
