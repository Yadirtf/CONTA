import '../dominio/numeracion.dart';

/// Lee la respuesta de GET /numeracion. Un campo que falta es un error de formato; un nivel o una clase que esta
/// versión de la app no conoce se ignoran (la API puede crecer antes que la app).
List<EstadoDeNumeracion> numeracionDeJson(Object? datos) => [
  for (final c in (datos as Map)['clases'] as List) ?_estadoDeJson(c as Map),
];

EstadoDeNumeracion? _estadoDeJson(Map c) {
  final clase = ClaseDeNumeracion.de(c['clase']);
  if (clase == null) return null;
  return EstadoDeNumeracion(
    clase: clase,
    prefijo: c['prefijo'] as String,
    numero: c['numero'] as String,
    disponibles: c['disponibles'] as int,
    total: c['total'] as int,
    vigenteDesde: c['vigenteDesde'] as String,
    vigenteHasta: c['vigenteHasta'] as String,
    enUso: c['enUso'] as bool,
    niveles: {
      for (final n in c['niveles'] as List) ?NivelDeNumeracion.de(n),
    },
    conRelevo: c['conRelevo'] as bool,
    atender: c['atender'] as bool,
  );
}
