/**
 * HU-06.05: el celular enmascarado (+57 300 *** 4567) de cada persona, para que el dueño sepa quién cobró cada serie.
 * Lo implementa el módulo de identidad por su API pública: facturación nunca lee sus tablas.
 */
export interface CelularesDeQuienVende {
  de(usuarioIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export const CELULARES_DE_QUIEN_VENDE = Symbol('CelularesDeQuienVende');
