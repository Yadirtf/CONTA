import 'package:http/http.dart' as http;

import '../../../nucleo/api/cliente_de_api.dart';
import '../dominio/ventas.dart';
import 'trazabilidad_de_json.dart';

/// HU-06.05: la trazabilidad de las ventas sin internet, con X-Empresa.
class TrazabilidadSinConexionHttp implements RepositorioDeTrazabilidadSinConexion {
  TrazabilidadSinConexionHttp(
    String urlApi, {
    required String? Function() token,
    http.Client? cliente,
    Duration limite = const Duration(seconds: 20),
  }) : _api = ClienteDeApi(urlApi, token: token, cliente: cliente, limite: limite);

  final ClienteDeApi _api;

  @override
  Future<Respuesta<TrazabilidadSinConexion>> consultar(String empresaId) =>
      _api.pedir('GET', '/ventas-sin-conexion', trazabilidadDeJson, empresaId: empresaId);
}
