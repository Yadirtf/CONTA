import '../dominio/ventas.dart';

// HU-06.05: el cuaderno sin conexión en JSON, para el almacén cifrado. Guarda lo justo para reenviar el mismo pedido;
// el precio va solo para mostrar el recibo, la API nunca lo recibe.

Map<String, Object?> jsonDeCuaderno(CuadernoSinConexion c) => {
  'version': 1,
  'dispositivo': c.dispositivo,
  'ultimas': c.ultimas,
  'pendientes': [for (final v in c.pendientes) _jsonDeVenta(v)],
};

/// Lanza FormatException si el texto no es un cuaderno válido: quien lo lee nunca lo reemplaza por uno vacío.
CuadernoSinConexion cuadernoDeJson(Object? datos) {
  try {
    final d = datos as Map;
    if (d['version'] != 1) throw const FormatException('Versión del cuaderno desconocida');
    return CuadernoSinConexion(
      dispositivo: d['dispositivo'] as String,
      ultimas: {for (final e in (d['ultimas'] as Map).entries) e.key as String: e.value as int},
      pendientes: [for (final v in d['pendientes'] as List) _ventaDeJson(v as Map)],
    );
  } on FormatException {
    rethrow;
  } on Object catch (e) {
    throw FormatException('Cuaderno sin conexión ilegible', '$e');
  }
}

Map<String, Object?> _jsonDeVenta(VentaEnEspera v) {
  final p = v.pedido;
  final s = p.sinConexion!;
  return {
    'empresaId': v.empresaId,
    'celular': v.celular,
    'id': p.id,
    'lineas': [
      for (final l in p.carrito.lineas)
        {'id': l.articulo.id, 'nombre': l.articulo.nombre, 'precio': l.articulo.precio, 'cantidad': l.cantidad},
    ],
    'medioDePago': p.medioDePago.valor,
    'comprador': p.comprador == null ? null : {'id': p.comprador!.id, 'nombre': p.comprador!.nombre},
    'pideFactura': p.pideFactura,
    'dispositivo': s.dispositivo,
    'secuencia': s.secuencia,
    'vendidaEn': s.vendidaEn.toUtc().toIso8601String(),
    'problema': v.problema,
  };
}

VentaEnEspera _ventaDeJson(Map d) {
  final comprador = d['comprador'] as Map?;
  var carrito = const Carrito();
  for (final l in d['lineas'] as List) {
    final linea = l as Map;
    final articulo = ArticuloEnVenta(id: linea['id'] as String, nombre: linea['nombre'] as String, precio: linea['precio'] as String);
    carrito = carrito.cambiar(articulo, linea['cantidad'] as int);
  }
  return VentaEnEspera(
    empresaId: d['empresaId'] as String,
    celular: d['celular'] as String,
    problema: d['problema'] as String?,
    pedido: PedidoDeVenta(
      id: d['id'] as String,
      carrito: carrito,
      medioDePago: MedioDePago.values.firstWhere((m) => m.valor == d['medioDePago']),
      comprador: comprador == null ? null : CompradorDeLaVenta(id: comprador['id'] as String, nombre: comprador['nombre'] as String),
      pideFactura: d['pideFactura'] as bool,
      sinConexion: DatosSinConexion(
        dispositivo: d['dispositivo'] as String,
        secuencia: d['secuencia'] as int,
        vendidaEn: DateTime.parse(d['vendidaEn'] as String),
      ),
    ),
  );
}
