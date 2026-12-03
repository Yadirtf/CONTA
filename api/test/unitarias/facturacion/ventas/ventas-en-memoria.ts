import type { ContextoEmpresa, UnidadDeTrabajo } from '../../../../src/compartido/aplicacion/index.js';
import type { CatalogoDeVenta } from '../../../../src/modulos/facturacion/aplicacion/puertos/catalogo-de-venta.js';
import type { IntentoDeCorreo } from '../../../../src/modulos/facturacion/aplicacion/puertos/repositorio-de-correos.js';
import type { FacturaDeLaVenta } from '../../../../src/modulos/facturacion/aplicacion/puertos/repositorio-de-ventas.js';
import type { RepositoriosDeVenta } from '../../../../src/modulos/facturacion/aplicacion/puertos/repositorios-de-venta.js';
import { type ArticuloDelCatalogo, CorreoDeFactura, numeroProvisional, type Participante, ResolucionDeNumeracion, type Venta } from '../../../../src/modulos/facturacion/dominio/index.js';
import { adquirenteDePrueba, emisorDePrueba } from '../datos-de-prueba.js';
import { arroz, gaseosa } from './apoyo.js';

/**
 * Ventas, numeración y cola de emisión en memoria, para probar las reglas de RegistrarVenta sin base de datos.
 * Las garantías de concurrencia y de permisos de PostgreSQL se prueban en test/integracion/ventas.
 */
export class VentasEnMemoria implements UnidadDeTrabajo<RepositoriosDeVenta> {
  emisor: Participante | null = emisorDePrueba();
  resolucion: ResolucionDeNumeracion | null = ResolucionDeNumeracion.crear({
    numero: '18760000001',
    prefijo: 'SETP',
    desde: 990000000,
    hasta: 990000002,
    vigenteDesde: '2019-01-19',
    vigenteHasta: '2030-01-19',
  });
  /** HU-06.02: la resolución del tiquete POS; sin ella, todo sale con factura. */
  resolucionPos: ResolucionDeNumeracion | null = null;
  siguiente = 990000000;
  /** El último número de la resolución: con el de siempre, el rango se agota a la cuarta venta. */
  ultimoDelRango = 990000002;
  ventasDelDia = 0;
  cupoDePersonaAgotado = false;
  /** HU-07.04: «siempre factura» y la clave técnica de la resolución de factura. */
  siempreFactura = false;
  claveDelRango: string | null = null;
  readonly guardadas = new Map<string, Venta>();
  readonly encoladas: string[] = [];
  /** HU-06.08: la factura enviada de cada venta, por id de venta. */
  readonly facturas = new Map<string, FacturaDeLaVenta>();
  readonly correos = new Map<string, CorreoDeFactura>();
  readonly intentosDeCorreo: IntentoDeCorreo[] = [];
  /** HU-06.05: número provisional de cada venta hecha sin internet, por id de venta. */
  readonly provisionales = new Map<string, { usuarioId: string; provisional: string; vendidaEn: Date | null }>();

  ejecutar<T>(_contexto: ContextoEmpresa, trabajo: (r: RepositoriosDeVenta) => Promise<T>): Promise<T> {
    const antes = this.siguiente;
    return trabajo(this.repositorios()).catch((error: unknown) => {
      this.siguiente = antes; // La transacción se deshace con su número.
      throw error;
    });
  }

  private repositorios(): RepositoriosDeVenta {
    return {
      ventas: {
        conId: (id) => {
          const venta = this.guardadas.get(id);
          return Promise.resolve(venta ? { venta, resolucionId: idDeResolucion(venta) } : null);
        },
        huellaDe: (id) => Promise.resolve(this.guardadas.get(id)?.datos.huella ?? null),
        guardar: (venta) => {
          if (this.guardadas.has(venta.id)) return Promise.resolve(false);
          this.guardadas.set(venta.id, venta);
          return Promise.resolve(true);
        },
        contarDesde: () => Promise.resolve(this.ventasDelDia),
        consumirCupoDePersona: () => Promise.resolve(!this.cupoDePersonaAgotado),
        registrarEmision: () => Promise.resolve(),
        envioDe: () => Promise.resolve(null),
        facturaDe: (id) => Promise.resolve(this.facturas.get(id) ?? null),
        deEnvio: (envioId) => {
          const venta = this.guardadas.get(envioId.replace(/^envio-/, ''));
          return Promise.resolve(venta ? { venta, resolucionId: idDeResolucion(venta) } : null);
        },
        recientes: (limite) =>
          Promise.resolve(
            [...this.guardadas.values()].slice(-limite).reverse().map((v) => ({
              id: v.id,
              numero: v.datos.numero.aTexto(),
              clase: v.clase,
              emitidaEn: v.datos.emitidaEn,
              comprador: v.datos.comprador.razonSocial,
              total: v.total.aTexto(),
              estadoDelEnvio: this.facturas.get(v.id)?.estado ?? null,
            })),
          ),
      },
      correos: {
        buscar: (id) => {
          const c = this.correos.get(id);
          return Promise.resolve(c ? CorreoDeFactura.reconstituir(c.instantanea()) : null);
        },
        solicitar: (correo) => {
          if (!this.correos.has(correo.ventaId)) this.correos.set(correo.ventaId, correo);
          return Promise.resolve();
        },
        actualizar: (correo, leido) => {
          const actual = this.correos.get(correo.ventaId)?.instantanea();
          if (actual?.intentos !== leido.intentos || actual.ultimaFalla !== leido.ultimaFalla) return Promise.resolve(false);
          this.correos.set(correo.ventaId, CorreoDeFactura.reconstituir(correo.instantanea()));
          return Promise.resolve(true);
        },
        registrarIntento: (intento) => Promise.resolve(void this.intentosDeCorreo.push(intento)),
      },
      preferencias: { siempreFactura: () => Promise.resolve(this.siempreFactura) },
      sinConexion: {
        // Como la base: la serie es de quien registró la venta, y un número provisional es de una sola venta de la serie.
        registrar: (ventaId, venta) => {
          const usuarioId = this.guardadas.get(ventaId)?.datos.creadaPor ?? '';
          const provisional = numeroProvisional(venta);
          const ocupado = [...this.provisionales.values()].some((p) => p.usuarioId === usuarioId && p.provisional === provisional);
          if (this.provisionales.has(ventaId) || ocupado) return Promise.resolve(false);
          this.provisionales.set(ventaId, { usuarioId, provisional, vendidaEn: venta.vendidaEn });
          return Promise.resolve(true);
        },
        provisionalDe: (ventaId) => Promise.resolve(this.provisionales.get(ventaId)?.provisional ?? null),
        series: (limite) => {
          const porSerie = new Map<string, { usuarioId: string; dispositivo: string; secuencias: number[] }>();
          for (const { usuarioId, provisional } of this.provisionales.values()) {
            const [, dispositivo = '', secuencia = '0'] = provisional.split('-');
            const llave = `${usuarioId}/${dispositivo}`;
            const serie = porSerie.get(llave) ?? { usuarioId, dispositivo, secuencias: [] };
            porSerie.set(llave, { ...serie, secuencias: [...serie.secuencias, Number(secuencia)] });
          }
          return Promise.resolve([...porSerie.values()].slice(0, limite).map((s) => ({ ...s, ultimaLlegada: new Date(0) })));
        },
        recientes: () => Promise.resolve([]),
      },
      numeracion: {
        emisor: () => Promise.resolve(this.emisor),
        resolucionVigente: (_fecha, clase) =>
          Promise.resolve(
            clase === 'pos'
              ? this.resolucionPos && { id: 'rpos', resolucion: this.resolucionPos }
              : this.resolucion && { id: 'r', resolucion: this.resolucion },
          ),
        resolucion: (id) => Promise.resolve(id === 'rpos' ? this.resolucionPos : this.resolucion),
        claveTecnica: () => Promise.resolve(this.claveDelRango),
        reservarConsecutivo: () => {
          if (this.siguiente > this.ultimoDelRango) return Promise.resolve(null);
          this.siguiente += 1;
          return Promise.resolve(this.siguiente - 1);
        },
      },
      emisiones: {
        encolar: (ventaId) => {
          this.encoladas.push(ventaId);
          return Promise.resolve();
        },
        completar: () => Promise.resolve(),
        registrarFalla: () => Promise.resolve(1),
        reprogramar: () => Promise.resolve(),
        fallasDe: () => Promise.resolve(null),
      },
    };
  }
}

const idDeResolucion = (venta: Venta) => (venta.clase === 'pos' ? 'rpos' : 'r');

/** Catálogo con una gaseosa gravada y un arroz excluido; el comprador existe salvo que se diga lo contrario. */
export class CatalogoEnMemoria implements CatalogoDeVenta {
  articulos: ArticuloDelCatalogo[] = [gaseosa(), arroz()];
  compradorExiste = true;
  leer(_c: unknown, ids: readonly string[], compradorId: string | null) {
    const comprador = compradorId === null || this.compradorExiste ? adquirenteDePrueba() : null;
    return Promise.resolve({ articulos: this.articulos.filter((a) => ids.includes(a.productoId)), comprador });
  }
}
