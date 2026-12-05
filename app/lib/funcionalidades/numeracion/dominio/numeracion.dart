// HU-06.07: cuántos números le quedan al negocio para facturar. Dart puro: lo calcula la API, la app lo muestra.

import '../../../nucleo/respuesta.dart';

export '../../../nucleo/respuesta.dart';

/// Lo que puede pasarle a una resolución, como lo escribe la API.
enum NivelDeNumeracion {
  porAgotarse('por-agotarse'),
  porVencer('por-vencer'),
  agotada('agotada'),
  vencida('vencida');

  const NivelDeNumeracion(this.codigo);
  final String codigo;

  static NivelDeNumeracion? de(Object? codigo) => values.where((n) => n.codigo == codigo).firstOrNull;
}

/// Factura electrónica o tiquete POS.
enum ClaseDeNumeracion {
  factura('factura'),
  pos('pos');

  const ClaseDeNumeracion(this.codigo);
  final String codigo;

  static ClaseDeNumeracion? de(Object? codigo) => values.where((c) => c.codigo == codigo).firstOrNull;
}

/// Cómo va la numeración de una clase de documento (GET /numeracion).
final class EstadoDeNumeracion {
  const EstadoDeNumeracion({
    required this.clase,
    required this.prefijo,
    required this.numero,
    required this.disponibles,
    required this.total,
    required this.vigenteDesde,
    required this.vigenteHasta,
    required this.enUso,
    required this.niveles,
    required this.conRelevo,
    required this.atender,
  });

  final ClaseDeNumeracion clase;
  final String prefijo;

  /// Número de la resolución de la DIAN.
  final String numero;
  final int disponibles;
  final int total;

  /// AAAA-MM-DD
  final String vigenteDesde;

  /// AAAA-MM-DD
  final String vigenteHasta;

  /// Hoy se puede facturar con esta clase.
  final bool enUso;
  final Set<NivelDeNumeracion> niveles;

  /// Ya hay otra resolución cargada que seguirá.
  final bool conRelevo;

  /// El dueño tiene que pedir otra resolución a la DIAN y cargarla.
  final bool atender;
}

abstract interface class RepositorioDeNumeracion {
  Future<Respuesta<List<EstadoDeNumeracion>>> consultar(String empresaId);
}
