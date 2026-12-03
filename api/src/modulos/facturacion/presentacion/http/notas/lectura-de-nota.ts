import { BadRequestException } from '@nestjs/common';
import { MAXIMO_DE_CARGOS, MAXIMO_DE_LINEAS, pedidoDeNota, type PedidoDeNota } from '../../../dominio/index.js';

// Solo la forma de la petición; las reglas las aplica el dominio. Un campo que no se espera (un total, un IVA, un
// precio) se rechaza: las líneas de crédito salen de la venta guardada, nunca de montos de la app.
const CAMPOS_DE_LA_NOTA = new Set(['id', 'tipo', 'concepto', 'motivo', 'lineas']);
const CAMPOS_POR_CONCEPTO: Readonly<Record<string, ReadonlySet<string>>> = {
  devolucion: new Set(['orden', 'cantidad']),
  rebaja: new Set(['orden', 'valor']),
  'ajuste-de-precio': new Set(['orden', 'valor']),
  anulacion: new Set(),
  intereses: new Set(['descripcion', 'valor', 'tipoDeIva', 'tarifaIva']),
  gastos: new Set(['descripcion', 'valor', 'tipoDeIva', 'tarifaIva']),
  'cambio-de-valor': new Set(['descripcion', 'valor', 'tipoDeIva', 'tarifaIva']),
  otros: new Set(['descripcion', 'valor', 'tipoDeIva', 'tarifaIva']),
};
const LARGO_MAXIMO_CORTO = 40;
const LINEAS_MAXIMAS = Math.max(MAXIMO_DE_LINEAS, MAXIMO_DE_CARGOS);

const campoInvalido = (campo: string) =>
  new BadRequestException({ codigo: 'peticion.campo-invalido', mensaje: `Revisa el campo ${campo}` });

function sinCamposDeMas(valor: unknown, permitidos: ReadonlySet<string>, campo: string): void {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw campoInvalido(campo);
  const extra = Object.keys(valor).find((k) => !permitidos.has(k));
  if (extra !== undefined) throw campoInvalido(campo === 'cuerpo' ? extra.slice(0, LARGO_MAXIMO_CORTO) : campo);
}

const textoCorto = (valor: unknown): valor is string => typeof valor === 'string' && valor.length <= LARGO_MAXIMO_CORTO;

/** Lee el cuerpo de POST /ventas/:id/notas. La venta es la de la ruta. Cantidades y valores llegan en texto. */
export function pedidoDeNotaDe(ventaId: string, cuerpo: unknown): PedidoDeNota {
  sinCamposDeMas(cuerpo, CAMPOS_DE_LA_NOTA, 'cuerpo');
  const { id, tipo, concepto, motivo, lineas } = cuerpo as Record<string, unknown>;
  if (!textoCorto(id)) throw campoInvalido('id');
  if (!textoCorto(tipo)) throw campoInvalido('tipo');
  if (!textoCorto(concepto)) throw campoInvalido('concepto');
  if (typeof motivo !== 'string' || motivo.length > 1000) throw campoInvalido('motivo');
  const lista = lineas ?? [];
  if (!Array.isArray(lista) || lista.length > LINEAS_MAXIMAS) throw campoInvalido('lineas');
  // Object.hasOwn: «__proto__» o «toString» no caen en el prototipo (hallazgo B1 del atacante).
  const permitidos = Object.hasOwn(CAMPOS_POR_CONCEPTO, concepto) ? CAMPOS_POR_CONCEPTO[concepto] : undefined;
  if (permitidos) for (const linea of lista) sinCamposDeMas(linea, permitidos, 'lineas');
  return pedidoDeNota({ id, ventaId, tipo, concepto, motivo, lineas: lista });
}
