import type { Despertador } from '../../aplicacion/puertos/cola-de-trabajos.js';

/** Horas pendientes que se recuerdan; las demás las recupera el endpoint interno desde la cola durable. */
export const MAXIMO_DE_HORAS_PENDIENTES = 1000;

/**
 * Despertador dentro del proceso: un solo temporizador, siempre para la hora más próxima que se pidió, y la lista
 * de las demás horas pedidas para no perderlas al sonar (HU-06.04: con la DIAN caída cada envío pide su reintento).
 * Al sonar procesa un lote; si el lote vino lleno, vuelve a sonar enseguida. No es durable: si el proceso se
 * reinicia, los trabajos siguen en la cola y los recupera el endpoint interno (ADR-0008).
 */
export class DespertadorEnProceso implements Despertador {
  private temporizador: ReturnType<typeof setTimeout> | undefined;
  private horaProgramada: number | undefined;
  private readonly pendientes = new Set<number>();
  private procesando = false;

  constructor(
    /** Procesa un lote de trabajos vencidos y dice si quedó lleno (puede haber más). */
    private readonly alSonar: () => Promise<{ lleno: boolean }>,
    private readonly ahora: () => number = Date.now,
  ) {}

  programar(cuando: Date): void {
    const hora = cuando.getTime();
    if (this.horaProgramada !== undefined && this.horaProgramada <= hora) {
      if (hora > this.horaProgramada && this.pendientes.size < MAXIMO_DE_HORAS_PENDIENTES) this.pendientes.add(hora);
      return;
    }
    if (this.horaProgramada !== undefined && this.pendientes.size < MAXIMO_DE_HORAS_PENDIENTES) {
      this.pendientes.add(this.horaProgramada);
    }
    this.armar(hora);
  }

  detener(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = undefined;
    this.horaProgramada = undefined;
    this.pendientes.clear();
  }

  private armar(hora: number): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.horaProgramada = hora;
    this.temporizador = setTimeout(() => void this.sonar(), Math.max(0, hora - this.ahora()));
    this.temporizador.unref();
  }

  private async sonar(): Promise<void> {
    this.temporizador = undefined;
    this.horaProgramada = undefined;
    if (this.procesando) return;
    this.procesando = true;
    let lleno = false;
    try {
      ({ lleno } = await this.alSonar());
    } catch {
      // El endpoint interno y las reservas vencidas recuperan lo que no se procesó.
    } finally {
      this.procesando = false;
    }
    if (lleno) this.programar(new Date(this.ahora()));
    this.armarSiguientePendiente();
  }

  /** Lo vencido mientras sonaba ya lo tomó el lote; arma la próxima hora que quede. */
  private armarSiguientePendiente(): void {
    const ahora = this.ahora();
    for (const hora of this.pendientes) if (hora <= ahora) this.pendientes.delete(hora);
    if (this.pendientes.size === 0) return;
    const proxima = Math.min(...this.pendientes);
    this.pendientes.delete(proxima);
    this.programar(new Date(proxima));
  }
}
