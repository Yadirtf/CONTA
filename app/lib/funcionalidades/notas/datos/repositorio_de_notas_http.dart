import 'package:http/http.dart' as http;

import '../../../nucleo/api/cliente_de_api.dart';
import '../dominio/notas.dart';

/// Notas con la API de CONTA, siempre con X-Empresa.
class RepositorioDeNotasHttp implements RepositorioDeNotas {
  RepositorioDeNotasHttp(
    String urlApi, {
    required String? Function() token,
    http.Client? cliente,
    Duration limite = const Duration(seconds: 20),
  }) : _api = ClienteDeApi(urlApi, token: token, cliente: cliente, limite: limite);

  final ClienteDeApi _api;

  @override
  Future<Respuesta<VentaParaCorregir>> venta(String empresaId, String ventaId) =>
      _api.pedir('GET', '/ventas/${Uri.encodeComponent(ventaId)}', ventaParaCorregirDeJson, empresaId: empresaId);

  @override
  Future<Respuesta<NotaEmitida>> corregir(String empresaId, String ventaId, PedidoDeCorreccion pedido) => _api.pedir(
    'POST',
    '/ventas/${Uri.encodeComponent(ventaId)}/notas',
    notaDeJson,
    empresaId: empresaId,
    cuerpo: pedido.aJson(),
  );
}

/// Lee la venta. Sin líneas (una API anterior) no hay nada que devolver por productos: solo se puede anular.
VentaParaCorregir ventaParaCorregirDeJson(Object? datos) {
  final d = datos as Map;
  return VentaParaCorregir(
    id: d['id'] as String,
    numero: d['numero'] as String,
    aprobada: d['estado'] == 'aceptada' && (d['documento'] ?? 'factura') == 'factura',
    lineas: [
      for (final l in (d['lineas'] as List?) ?? const [])
        LineaCorregible(
          orden: (l as Map)['orden'] as int,
          descripcion: l['descripcion'] as String,
          cantidad: l['cantidad'] as String,
          total: l['total'] as String,
        ),
    ],
  );
}

NotaEmitida notaDeJson(Object? datos) {
  final d = datos as Map;
  return NotaEmitida(
    id: d['id'] as String,
    numero: d['numero'] as String,
    nombreDelDocumento: d['nombreDelDocumento'] as String,
    total: d['total'] as String,
    mensaje: d['mensaje'] as String,
  );
}
