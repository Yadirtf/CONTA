import 'package:http/http.dart' as http;

import '../../../nucleo/api/cliente_de_api.dart';
import '../dominio/numeracion.dart';
import 'numeracion_de_json.dart';

/// HU-06.07: el estado de la numeración del negocio, con X-Empresa.
class NumeracionHttp implements RepositorioDeNumeracion {
  NumeracionHttp(
    String urlApi, {
    required String? Function() token,
    http.Client? cliente,
    Duration limite = const Duration(seconds: 20),
  }) : _api = ClienteDeApi(urlApi, token: token, cliente: cliente, limite: limite);

  final ClienteDeApi _api;

  @override
  Future<Respuesta<List<EstadoDeNumeracion>>> consultar(String empresaId) =>
      _api.pedir('GET', '/numeracion', numeracionDeJson, empresaId: empresaId);
}
