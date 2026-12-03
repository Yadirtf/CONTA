import 'package:material_ui/material_ui.dart';

import '../dominio/ventas.dart';

/// Carga «Ventas sin internet» (HU-06.05): la serie de cada celular y los recibos que ya tienen factura.
class ControladorDeTrazabilidad extends ChangeNotifier {
  ControladorDeTrazabilidad(this._repositorio, this.empresaId);

  final RepositorioDeTrazabilidadSinConexion _repositorio;
  final String empresaId;

  TrazabilidadSinConexion? trazabilidad;
  String? aviso;
  bool cargando = false;
  bool _cerrado = false;

  Future<void> cargar() async {
    cargando = true;
    aviso = null;
    notifyListeners();
    final respuesta = await _repositorio.consultar(empresaId);
    if (_cerrado) return;
    switch (respuesta) {
      case Exito(:final valor):
        trazabilidad = valor;
      case Rechazo(:final mensaje):
        aviso = mensaje;
    }
    cargando = false;
    notifyListeners();
  }

  @override
  void dispose() {
    _cerrado = true;
    super.dispose();
  }
}
