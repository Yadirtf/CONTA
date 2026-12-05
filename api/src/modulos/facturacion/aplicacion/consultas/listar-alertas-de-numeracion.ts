import type { AlertaDeNumeracionReciente, AlertasDeNumeracion } from '../puertos/alertas-de-numeracion.js';
import { MAXIMO_DE_ALERTAS } from './listar-alertas-recientes.js';

/** HU-06.07: las alertas de numeración más recientes de todas las empresas, para soporte (endpoint interno). */
export class ListarAlertasDeNumeracion {
  constructor(private readonly alertas: Pick<AlertasDeNumeracion, 'recientes'>) {}

  ejecutar(limite = 50): Promise<AlertaDeNumeracionReciente[]> {
    const acotado = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), MAXIMO_DE_ALERTAS) : 50;
    return this.alertas.recientes(acotado);
  }
}
