import { DespertadorEnProceso } from '../../../../src/modulos/facturacion/infraestructura/cola/despertador-en-proceso.js';

describe('DespertadorEnProceso (HU-02.03)', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  it('mantiene un solo temporizador para la hora más próxima y recuerda las demás (HU-06.04)', async () => {
    const alSonar = vi.fn().mockResolvedValue({ lleno: false });
    const despertador = new DespertadorEnProceso(alSonar);
    despertador.programar(new Date(5_000));
    despertador.programar(new Date(1_000));
    despertador.programar(new Date(3_000));
    despertador.programar(new Date(3_000));
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(alSonar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(alSonar).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(alSonar).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(alSonar).toHaveBeenCalledTimes(3);
  });

  it('si una hora vence mientras procesa un lote, vuelve a sonar una vez al terminar (hallazgo B3)', async () => {
    const alSonar = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 2_000));
      return { lleno: false };
    });
    const despertador = new DespertadorEnProceso(alSonar);
    despertador.programar(new Date(1_000));
    despertador.programar(new Date(2_000));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(alSonar).toHaveBeenCalledTimes(2);
  });

  it('si el lote vino lleno, vuelve a sonar enseguida; un error no lo detiene para siempre', async () => {
    const alSonar = vi
      .fn()
      .mockResolvedValueOnce({ lleno: true })
      .mockRejectedValueOnce(new Error('base caída'))
      .mockResolvedValue({ lleno: false });
    const despertador = new DespertadorEnProceso(alSonar);
    despertador.programar(new Date(0));
    await vi.advanceTimersByTimeAsync(10);
    expect(alSonar).toHaveBeenCalledTimes(2);
    despertador.programar(new Date(100));
    await vi.advanceTimersByTimeAsync(100);
    expect(alSonar).toHaveBeenCalledTimes(3);
  });

  it('detener cancela lo programado', async () => {
    const alSonar = vi.fn().mockResolvedValue({ lleno: false });
    const despertador = new DespertadorEnProceso(alSonar);
    despertador.programar(new Date(1_000));
    despertador.programar(new Date(2_000));
    despertador.detener();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(alSonar).not.toHaveBeenCalled();
  });
});
