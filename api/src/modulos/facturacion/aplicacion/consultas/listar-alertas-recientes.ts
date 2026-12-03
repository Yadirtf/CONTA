import type { AlertaReciente, ConsultaDeAlertasRecientes } from '../puertos/avisos-de-alertas.js';

export const MAXIMO_DE_ALERTAS = 200;

/** HU-06.04: las alertas de contingencia más recientes de todas las empresas, para soporte (endpoint interno). */
export class ListarAlertasRecientes {
  constructor(private readonly consulta: ConsultaDeAlertasRecientes) {}

  ejecutar(limite = 50): Promise<AlertaReciente[]> {
    const acotado = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), MAXIMO_DE_ALERTAS) : 50;
    return this.consulta.recientes(acotado);
  }
}
