// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

/// HU-06.05 (ADR-0020): lo que el celular dice de una venta que hizo sin internet. El número provisional es de la
/// serie propia del celular, sin saltos, y no es fiscal: el número de la factura y su hora los pone la API cuando la
/// venta llega, porque la DIAN exige que la factura se emita cuando se firma.
final class DatosSinConexion {
  const DatosSinConexion({required this.dispositivo, required this.secuencia, required this.vendidaEn});

  /// 8 hexadecimales en mayúsculas, uno por instalación de la app.
  final String dispositivo;

  /// 1, 2, 3… en este celular.
  final int secuencia;

  /// La hora del celular cuando se cobró. Solo informativa.
  final DateTime vendidaEn;

  /// «P-A1B2C3D4-0007»: el mismo formato que devuelve la API.
  String get provisional => 'P-$dispositivo-${secuencia.toString().padLeft(4, '0')}';

  static final formatoDelDispositivo = RegExp(r'^[0-9A-F]{8}$');
}
