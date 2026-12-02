import type { Reloj } from '../../../../compartido/aplicacion/index.js';
import type { FuenteDeNotasPendientes } from '../puertos/cola-de-emision-de-notas.js';
import type { EmitirNota } from './emitir-nota.js';
import type { ResumenDelLote } from './procesar-trabajos-vencidos.js';

export const LOTE_DE_NOTAS = 20;

/** Reparador de las notas (HU-06.03): igual que el de las ventas, cada nota con su empresa y sin frenar el lote. */
export class CompletarNotasPendientes {
  constructor(
    private readonly fuente: FuenteDeNotasPendientes,
    private readonly emitir: Pick<EmitirNota, 'ejecutar'>,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(limite = LOTE_DE_NOTAS): Promise<ResumenDelLote> {
    const pendientes = await this.fuente.tomarVencidas(this.reloj.ahora(), limite);
    let conError = 0;
    for (const { empresaId, notaId } of pendientes) {
      try {
        await this.emitir.ejecutar({ empresaId }, notaId);
      } catch {
        conError += 1;
      }
    }
    return { tomados: pendientes.length, conError };
  }
}
