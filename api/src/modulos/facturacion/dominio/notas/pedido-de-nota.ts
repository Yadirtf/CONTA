import { ErrorDominio, textoLimpio } from '../../../../compartido/dominio/index.js';
import { MAXIMO_DE_LINEAS } from '../ventas/limites-de-ventas.js';
import { type ConceptoDeNota, conceptoDeNota } from './concepto-de-nota.js';
import { MAXIMO_DE_CARGOS, MOTIVO_MAXIMO, MOTIVO_MINIMO } from './limites-de-notas.js';
import { tipoDeNota } from './tipo-de-nota.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Devolver parte de una línea de la factura: su orden (1, 2…) y cuántas unidades vuelven. */
export interface LineaDevuelta {
  readonly orden: number;
  readonly cantidad: string;
}

/** Rebajar el valor de una línea de la factura: cuánto se rebaja, con IVA incluido. */
export interface LineaRebajada {
  readonly orden: number;
  readonly valor: string;
}

/** Un cargo nuevo de la nota débito: qué es, cuánto vale con IVA incluido y cómo lo trata el IVA. */
export interface CargoPedido {
  readonly descripcion: string;
  readonly valor: string;
  readonly tipoDeIva: string;
  readonly tarifaIva: string | null;
}

/**
 * Lo que pide la app para corregir una venta (HU-06.03). Nunca trae precios ni IVA de las líneas de la factura:
 * salen de la venta guardada. Solo la nota débito trae valores, porque cobra algo que la factura no tenía.
 */
export type PedidoDeNota = {
  /** Lo elige la app: repetir el envío no crea dos notas. */
  readonly id: string;
  readonly ventaId: string;
  /** Lo que escribe quien corrige; va a la DIAN como descripción de la corrección. */
  readonly motivo: string;
} & (
  | { readonly tipo: 'credito'; readonly concepto: 'anulacion' }
  | { readonly tipo: 'credito'; readonly concepto: 'devolucion'; readonly devoluciones: readonly LineaDevuelta[] }
  | { readonly tipo: 'credito'; readonly concepto: 'rebaja' | 'ajuste-de-precio'; readonly rebajas: readonly LineaRebajada[] }
  | { readonly tipo: 'debito'; readonly concepto: Exclude<ConceptoDeNota, 'anulacion' | 'devolucion' | 'rebaja' | 'ajuste-de-precio'>; readonly cargos: readonly CargoPedido[] }
);

interface DatosDelPedido {
  id: unknown;
  ventaId: unknown;
  tipo: unknown;
  concepto: unknown;
  motivo: unknown;
  /** Devoluciones, rebajas o cargos, según el concepto. */
  lineas: readonly unknown[];
}

/** Valida la forma del pedido. Los valores y las cantidades se revisan contra la venta en el dominio de la nota. */
export function pedidoDeNota(datos: DatosDelPedido): PedidoDeNota {
  if (typeof datos.id !== 'string' || !UUID.test(datos.id)) throw invalido('nota.id-invalido', 'El id de la nota es un UUID en minúsculas');
  if (typeof datos.ventaId !== 'string' || !UUID.test(datos.ventaId)) throw invalido('nota.venta-invalida', 'La venta se identifica con su id');
  const tipo = tipoDeNota(datos.tipo);
  const concepto = conceptoDeNota(tipo, datos.concepto);
  const comunes = { id: datos.id, ventaId: datos.ventaId, motivo: motivoDe(datos.motivo) };
  if (concepto === 'anulacion') {
    if (datos.lineas.length > 0) throw invalido('nota.lineas-invalidas', 'La anulación devuelve toda la factura: no lleva líneas');
    return { ...comunes, tipo: 'credito', concepto };
  }
  if (concepto === 'devolucion') {
    const devoluciones = sinRepetir(datos.lineas.map((l) => lineaDeLaFactura(l, 'cantidad')));
    return { ...comunes, tipo: 'credito', concepto, devoluciones: devoluciones.map(({ orden, texto }) => ({ orden, cantidad: texto })) };
  }
  if (concepto === 'rebaja' || concepto === 'ajuste-de-precio') {
    const rebajas = sinRepetir(datos.lineas.map((l) => lineaDeLaFactura(l, 'valor')));
    return { ...comunes, tipo: 'credito', concepto, rebajas: rebajas.map(({ orden, texto }) => ({ orden, valor: texto })) };
  }
  if (datos.lineas.length === 0 || datos.lineas.length > MAXIMO_DE_CARGOS) {
    throw invalido('nota.lineas-invalidas', `La nota débito lleva de 1 a ${MAXIMO_DE_CARGOS} cargos`);
  }
  return { ...comunes, tipo: 'debito', concepto, cargos: datos.lineas.map(cargoDe) };
}

/** Texto canónico del pedido, del que sale su huella: el mismo id con otro contenido no pasa por un reintento. */
export function textoCanonicoDeNota(pedido: PedidoDeNota): string {
  const lineas =
    'devoluciones' in pedido
      ? pedido.devoluciones.map((l) => [l.orden, l.cantidad])
      : 'rebajas' in pedido
        ? pedido.rebajas.map((l) => [l.orden, l.valor])
        : 'cargos' in pedido
          ? pedido.cargos.map((c) => [c.descripcion, c.valor, c.tipoDeIva, c.tarifaIva])
          : [];
  return JSON.stringify([pedido.id, pedido.ventaId, pedido.tipo, pedido.concepto, pedido.motivo, lineas]);
}

function motivoDe(valor: unknown): string {
  const motivo = typeof valor === 'string' ? textoLimpio(valor) : '';
  // Se cuenta por letras (puntos de código), como char_length en la base: un emoji no cuenta doble (hallazgo B2).
  const largo = [...motivo].length;
  if (largo < MOTIVO_MINIMO || largo > MOTIVO_MAXIMO) {
    throw invalido('nota.motivo-invalido', `Cuenta en ${MOTIVO_MINIMO} a ${MOTIVO_MAXIMO} letras por qué corriges la venta`);
  }
  return motivo;
}

/** Una línea que apunta a la factura: su orden y una cantidad o un valor, en texto (un number pierde precisión). */
function lineaDeLaFactura(valor: unknown, campo: 'cantidad' | 'valor'): { orden: number; texto: string } {
  const l = objeto(valor);
  const orden = l['orden'];
  const texto = l[campo];
  if (typeof orden !== 'number' || !Number.isInteger(orden) || orden < 1 || orden > MAXIMO_DE_LINEAS) {
    throw invalido('nota.linea-invalida', 'Cada línea dice el orden del producto en la factura (1, 2…)');
  }
  if (typeof texto !== 'string' || texto.length > 20) throw invalido('nota.linea-invalida', `Cada línea lleva ${campo} en texto`);
  return { orden, texto };
}

function sinRepetir<T extends { orden: number }>(lineas: T[]): T[] {
  if (lineas.length === 0 || lineas.length > MAXIMO_DE_LINEAS) {
    throw invalido('nota.lineas-invalidas', `La nota lleva de 1 a ${MAXIMO_DE_LINEAS} líneas de la factura`);
  }
  if (new Set(lineas.map((l) => l.orden)).size !== lineas.length) {
    throw invalido('nota.linea-repetida', 'Cada producto de la factura va una sola vez');
  }
  return [...lineas].sort((a, b) => a.orden - b.orden);
}

function cargoDe(valor: unknown): CargoPedido {
  const c = objeto(valor);
  const { descripcion, valor: monto, tipoDeIva, tarifaIva } = c;
  if (typeof descripcion !== 'string' || descripcion.length > 300) throw invalido('nota.cargo-invalido', 'Cada cargo lleva su descripción');
  if (typeof monto !== 'string' || monto.length > 20) throw invalido('nota.cargo-invalido', 'Cada cargo lleva su valor en texto');
  if (typeof tipoDeIva !== 'string' || tipoDeIva.length > 20) throw invalido('nota.cargo-invalido', 'Cada cargo dice cómo lo trata el IVA');
  if (tarifaIva !== null && tarifaIva !== undefined && (typeof tarifaIva !== 'string' || tarifaIva.length > 5)) {
    throw invalido('nota.cargo-invalido', 'La tarifa de IVA va en texto');
  }
  return { descripcion, valor: monto, tipoDeIva, tarifaIva: tarifaIva ?? null };
}

function objeto(valor: unknown): Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw invalido('nota.linea-invalida', 'Cada línea es un objeto');
  return valor as Record<string, unknown>;
}

const invalido = (codigo: string, mensaje: string) => new ErrorDominio(codigo, mensaje);
