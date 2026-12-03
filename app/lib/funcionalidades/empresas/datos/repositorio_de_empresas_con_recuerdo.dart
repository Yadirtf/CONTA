import '../dominio/empresas.dart';
import '../dominio/recuerdo_de_empresas.dart';

/// HU-06.05: las empresas de la API y, si la app se abre sin señal, las que se recordaron la última vez que hubo,
/// para llegar a «Vender» y cobrar sin internet. Cualquier otro rechazo (sesión vencida, sin permiso) pasa igual.
class RepositorioDeEmpresasConRecuerdo implements RepositorioDeEmpresas {
  RepositorioDeEmpresasConRecuerdo(this._api, this._recuerdo, {required this._celular});

  final RepositorioDeEmpresas _api;
  final RecuerdoDeEmpresas _recuerdo;
  final String? Function() _celular;

  @override
  Future<Respuesta<List<Empresa>>> misEmpresas() async {
    final respuesta = await _api.misEmpresas();
    final celular = _celular();
    if (celular == null) return respuesta;
    switch (respuesta) {
      case Exito(:final valor):
        // Recordar es una ayuda: si el almacén falla, la respuesta de la API sigue.
        await _recuerdo.guardar(celular, valor).catchError((Object _) {});
        return respuesta;
      case Rechazo(codigo: Rechazo.sinConexion):
        final recordadas = await _recuerdo.leer(celular);
        return recordadas == null ? respuesta : Exito(recordadas);
      case Rechazo():
        return respuesta;
    }
  }

  @override
  Future<Respuesta<Empresa>> datosDe(String empresaId) async {
    final respuesta = await _api.datosDe(empresaId);
    final celular = _celular();
    if (respuesta case Rechazo(codigo: Rechazo.sinConexion) when celular != null) {
      final recordada = (await _recuerdo.leer(celular))?.where((e) => e.id == empresaId).firstOrNull;
      if (recordada != null) return Exito(recordada);
    }
    return respuesta;
  }

  @override
  Future<Respuesta<Empresa>> crear(String razonSocial) => _api.crear(razonSocial);

  @override
  Future<Respuesta<void>> responderInvitacion(String empresaId, {required bool aceptar}) =>
      _api.responderInvitacion(empresaId, aceptar: aceptar);
}
