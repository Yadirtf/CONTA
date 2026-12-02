import { DecimalExacto, Dinero, esTipoDeIva, tratamientoDeIva } from '../../../../../compartido/dominio/index.js';
import { conceptoDeNota, NotaDeAjuste, NumeroDeFactura, tipoDeNota } from '../../../dominio/index.js';
import type { FilaDeLineaDeNota, FilaDeNota } from './tablas-notas.js';

type FilaNuevaDeNota = Omit<FilaDeNota, 'empresaId'>;
type FilaNuevaDeLinea = Omit<FilaDeLineaDeNota, 'empresaId'>;

/** Nota → filas, sin empresa: el repositorio pone la de la transacción y RLS la comprueba. */
export function filasDeNota(nota: NotaDeAjuste): { nota: FilaNuevaDeNota; lineas: FilaNuevaDeLinea[] } {
  const { datos } = nota;
  return {
    nota: {
      id: datos.id,
      huella: datos.huella,
      ventaId: datos.ventaId,
      tipo: datos.tipo,
      concepto: datos.concepto,
      motivo: datos.motivo,
      prefijo: datos.numero.prefijo,
      consecutivo: datos.numero.consecutivo,
      emitidaEn: datos.emitidaEn,
      base: nota.base.aTexto(),
      iva: nota.iva.aTexto(),
      total: nota.total.aTexto(),
      creadaPor: datos.creadaPor,
    },
    lineas: datos.lineas.map((l, i) => ({
      notaId: datos.id,
      orden: i + 1,
      ordenDeVenta: l.ordenDeVenta,
      descripcion: l.descripcion,
      codigo: l.codigo,
      unidad: l.unidad,
      cantidad: l.cantidad.aTexto(),
      cantidadDevuelta: l.cantidadDevuelta.aTexto(),
      tipoDeIva: l.iva.tipo,
      tarifaIva: l.iva.tarifa,
      base: l.desglose.base.aTexto(),
      iva: l.desglose.iva.aTexto(),
      total: l.desglose.total.aTexto(),
    })),
  };
}

/** Filas → nota. Lo guardado ya cumplió las reglas; una fila que no las cumple es un error de datos y se lanza. */
export function notaDeFilas(fila: FilaDeNota, lineas: readonly FilaDeLineaDeNota[]): NotaDeAjuste {
  const tipo = tipoDeNota(fila.tipo);
  return NotaDeAjuste.guardada({
    id: fila.id,
    huella: fila.huella,
    ventaId: fila.ventaId,
    tipo,
    concepto: conceptoDeNota(tipo, fila.concepto),
    motivo: fila.motivo,
    numero: NumeroDeFactura.de(fila.prefijo, fila.consecutivo),
    emitidaEn: fila.emitidaEn,
    creadaPor: fila.creadaPor,
    lineas: [...lineas]
      .sort((a, b) => a.orden - b.orden)
      .map((l) => {
        if (!esTipoDeIva(l.tipoDeIva)) throw new Error(`Línea de la nota ${fila.id} con un IVA que la tabla no admite`);
        return {
          ordenDeVenta: l.ordenDeVenta,
          descripcion: l.descripcion,
          codigo: l.codigo,
          unidad: l.unidad,
          cantidad: DecimalExacto.desde(l.cantidad),
          cantidadDevuelta: DecimalExacto.desde(l.cantidadDevuelta),
          iva: tratamientoDeIva(l.tipoDeIva, l.tarifaIva),
          desglose: { base: Dinero.de(l.base), iva: Dinero.de(l.iva), total: Dinero.de(l.total) },
        };
      }),
  });
}
