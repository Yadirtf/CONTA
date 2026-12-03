// HU-06.05 (ADR-0020): lo que el dueño ve de las ventas cobradas sin internet. Dart puro.

import '../../../nucleo/respuesta.dart';

/// La serie de recibos provisionales de un celular, como la ve la API.
final class SerieDeUnCelular {
  const SerieDeUnCelular({
    required this.dispositivo,
    required this.recibidas,
    required this.ultima,
    required this.faltan,
    required this.totalQueFalta,
    required this.ultimaLlegada,
  });

  /// Como aparece en el recibo: `P-<dispositivo>-0007`.
  final String dispositivo;

  /// Recibos de este celular que ya llegaron con su factura.
  final int recibidas;

  /// El número de recibo más alto que llegó.
  final int ultima;

  /// Los primeros recibos que faltan (la API manda hasta 50): siguen en el celular o se borraron.
  final List<int> faltan;

  /// Cuántos faltan en total; puede ser más que [faltan].
  final int totalQueFalta;
  final DateTime ultimaLlegada;

  /// Sin saltos: todos los recibos del 1 al [ultima] llegaron.
  bool get completa => totalQueFalta == 0;
}

/// Un recibo provisional con su factura y sus dos horas.
final class VentaLlegadaSinConexion {
  const VentaLlegadaSinConexion({
    required this.ventaId,
    required this.provisional,
    required this.numero,
    required this.total,
    required this.vendidaEn,
    required this.recibidaEn,
  });

  final String ventaId;
  final String provisional;

  /// El número de la factura o del tiquete POS.
  final String numero;
  final String total;

  /// Cuándo se cobró, según la hora del celular (solo informativa).
  final DateTime vendidaEn;

  /// Cuándo llegó a la API y se emitió la factura.
  final DateTime recibidaEn;
}

final class TrazabilidadSinConexion {
  const TrazabilidadSinConexion({required this.celulares, required this.ventas});

  final List<SerieDeUnCelular> celulares;

  /// Las más recientes, la que llegó más tarde primero.
  final List<VentaLlegadaSinConexion> ventas;

  bool get vacia => celulares.isEmpty && ventas.isEmpty;
}

/// Contrato con la API. Solo quien puede ver informes (dueño y contador) recibe respuesta.
abstract interface class RepositorioDeTrazabilidadSinConexion {
  Future<Respuesta<TrazabilidadSinConexion>> consultar(String empresaId);
}
