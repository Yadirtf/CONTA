import '../dominio/ventas.dart';

/// Lee la respuesta de GET /ventas-sin-conexion. Un campo que falta es un error de formato.
TrazabilidadSinConexion trazabilidadDeJson(Object? datos) {
  final d = datos as Map;
  return TrazabilidadSinConexion(
    celulares: [for (final c in d['celulares'] as List) _serieDeJson(c as Map)],
    ventas: [for (final v in d['ventas'] as List) _ventaDeJson(v as Map)],
  );
}

SerieDeUnCelular _serieDeJson(Map c) => SerieDeUnCelular(
  dispositivo: c['dispositivo'] as String,
  persona: c['persona'] as String,
  recibidas: c['recibidas'] as int,
  ultima: c['ultima'] as int,
  faltan: [for (final n in c['faltan'] as List) n as int],
  totalQueFalta: c['totalQueFalta'] as int,
  fueraDeOrden: [for (final n in c['fueraDeOrden'] as List) n as int],
  ultimaLlegada: DateTime.parse(c['ultimaLlegada'] as String),
);

VentaLlegadaSinConexion _ventaDeJson(Map v) => VentaLlegadaSinConexion(
  ventaId: v['ventaId'] as String,
  provisional: v['provisional'] as String,
  persona: v['persona'] as String,
  numero: v['numero'] as String,
  total: v['total'] as String,
  vendidaEn: switch (v['vendidaEn']) {
    final String hora => DateTime.parse(hora),
    null => null,
    _ => throw const FormatException('Hora de venta inválida'),
  },
  recibidaEn: DateTime.parse(v['recibidaEn'] as String),
);
