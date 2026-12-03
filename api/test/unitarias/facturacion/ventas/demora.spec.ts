import { estaDemorada } from '../../../../src/modulos/facturacion/aplicacion/ventas/falla-de-emision.js';

describe('estaDemorada (HU-06.01, HU-06.04)', () => {
  it('sin envío cuenta las fallas de la emisión', () => {
    expect(estaDemorada(null, 2)).toBe(false);
    expect(estaDemorada(null, 3)).toBe(true);
  });

  it('con la DIAN caída, tres fallas seguidas del envío ya muestran la demora', () => {
    expect(estaDemorada({ estado: 'pendiente', fallasSeguidas: 2 }, 0)).toBe(false);
    expect(estaDemorada({ estado: 'pendiente', fallasSeguidas: 3 }, 0)).toBe(true);
    expect(estaDemorada({ estado: 'en-validacion', fallasSeguidas: 5 }, 0)).toBe(true);
  });

  it('un envío terminado no está demorado', () => {
    expect(estaDemorada({ estado: 'aceptado', fallasSeguidas: 9 }, 9)).toBe(false);
  });
});
