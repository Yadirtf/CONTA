import type { ContextoEmpresa, UnidadDeTrabajo } from '../../../../src/compartido/aplicacion/index.js';
import { Dinero } from '../../../../src/compartido/dominio/index.js';
import type { EnvioDeLaNota } from '../../../../src/modulos/facturacion/aplicacion/puertos/repositorio-de-notas.js';
import type { FacturaDeLaVenta } from '../../../../src/modulos/facturacion/aplicacion/puertos/repositorio-de-ventas.js';
import type { RepositoriosDeNota } from '../../../../src/modulos/facturacion/aplicacion/puertos/repositorios-de-nota.js';
import type { Acreditado, NotaDeAjuste, TipoDeNota, Venta } from '../../../../src/modulos/facturacion/dominio/index.js';
import { emisorDePrueba } from '../datos-de-prueba.js';
import { CUFE, ventaDePrueba } from './datos-de-notas.js';

/**
 * Notas, series y bandeja en memoria, para probar las reglas de RegistrarNota y EmitirNota sin base de datos. Las
 * garantías de PostgreSQL (candado por venta, saldo en disparadores, RLS) se prueban en test/integracion/notas.
 */
export class NotasEnMemoria implements UnidadDeTrabajo<RepositoriosDeNota> {
  venta: Venta | null = ventaDePrueba();
  factura: FacturaDeLaVenta | null = { estado: 'aceptado', cufe: CUFE, codigoQr: '', emisor: emisorDePrueba(), xmlFirmado: '' };
  readonly siguiente: Record<TipoDeNota, number> = { credito: 1, debito: 1 };
  notasDelDia = 0;
  cupoAgotado = false;
  readonly guardadas = new Map<string, NotaDeAjuste>();
  readonly encoladas: string[] = [];
  readonly completadas: string[] = [];
  readonly fallas: string[] = [];
  readonly envios = new Map<string, EnvioDeLaNota>();
  readonly bloqueos: string[] = [];

  ejecutar<T>(_contexto: ContextoEmpresa, trabajo: (r: RepositoriosDeNota) => Promise<T>): Promise<T> {
    const antes = { ...this.siguiente };
    return trabajo(this.repositorios()).catch((error: unknown) => {
      Object.assign(this.siguiente, antes); // La transacción se deshace con su número.
      throw error;
    });
  }

  private acreditado(ventaId: string): Map<number, Acreditado> {
    const suma = new Map<number, Acreditado>();
    for (const nota of this.guardadas.values()) {
      if (nota.datos.ventaId !== ventaId || nota.datos.tipo !== 'credito') continue;
      for (const l of nota.datos.lineas) {
        if (l.ordenDeVenta === null) continue;
        const previo = suma.get(l.ordenDeVenta);
        suma.set(l.ordenDeVenta, {
          cantidad: previo ? previo.cantidad.sumar(l.cantidadDevuelta) : l.cantidadDevuelta,
          base: previo ? previo.base.sumar(l.desglose.base) : l.desglose.base,
          iva: previo ? previo.iva.sumar(l.desglose.iva) : l.desglose.iva,
        });
      }
    }
    return suma;
  }

  private repositorios(): RepositoriosDeNota {
    const deLaVenta = (id: string) => [...this.guardadas.values()].filter((n) => n.datos.ventaId === id);
    return {
      notas: {
        conId: (id) => Promise.resolve(this.guardadas.get(id) ?? null),
        huellaDe: (id) => Promise.resolve(this.guardadas.get(id)?.datos.huella ?? null),
        bloquearEmpresa: () => {
          this.bloqueos.push('empresa');
          return Promise.resolve();
        },
        bloquearVenta: (ventaId) => {
          this.bloqueos.push(ventaId);
          return Promise.resolve();
        },
        acreditadoDe: (ventaId) => Promise.resolve(this.acreditado(ventaId)),
        historialDe: (ventaId) => {
          const notas = deLaVenta(ventaId);
          const suma = (tipo: TipoDeNota) => Dinero.total(notas.filter((n) => n.datos.tipo === tipo).map((n) => n.total));
          return Promise.resolve({
            acreditado: suma('credito'),
            debitado: suma('debito'),
            notas: notas.length,
            debitos: notas.filter((n) => n.datos.tipo === 'debito').length,
          });
        },
        contarDesde: () => Promise.resolve(this.notasDelDia),
        consumirCupoDePersona: () => Promise.resolve(!this.cupoAgotado),
        guardar: (nota) => {
          if (this.guardadas.has(nota.id)) return Promise.resolve(false);
          this.guardadas.set(nota.id, nota);
          return Promise.resolve(true);
        },
        registrarEmision: (notaId, envioId) => {
          this.envios.set(notaId, { envioId, estado: 'pendiente', respuesta: null, fallasSeguidas: 0 });
          return Promise.resolve();
        },
        envioDe: (notaId) => Promise.resolve(this.envios.get(notaId) ?? null),
        deVenta: (ventaId) => Promise.resolve(deLaVenta(ventaId).map((nota) => ({ nota, estadoDelEnvio: null }))),
      },
      series: {
        reservar: (tipo) => Promise.resolve(this.siguiente[tipo]++),
      },
      emisiones: {
        encolar: (id) => {
          this.encoladas.push(id);
          return Promise.resolve();
        },
        completar: (id) => {
          this.completadas.push(id);
          return Promise.resolve();
        },
        registrarFalla: (_id, codigo) => {
          this.fallas.push(codigo);
          return Promise.resolve(this.fallas.length);
        },
        reprogramar: () => Promise.resolve(),
        fallasDe: () => Promise.resolve(null),
      },
      ventas: {
        conId: (id) => Promise.resolve(this.venta?.id === id ? { venta: this.venta, resolucionId: 'r1' } : null),
        facturaDe: (id) => Promise.resolve(this.venta?.id === id ? this.factura : null),
      },
    };
  }
}
