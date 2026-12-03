import 'package:material_ui/material_ui.dart';

import '../../../nucleo/id_nuevo.dart';
import '../dominio/notas.dart';

/// Qué corrige la persona: toda la venta o algunos productos.
enum QueSeCorrige { todo, productos }

/// «Corregir venta» (HU-06.03): carga la venta, lleva las unidades que vuelven y manda la nota crédito. El id del
/// pedido se elige una vez: si no hay señal y se toca otra vez, la API no crea dos notas.
class ControladorDeCorreccion extends ChangeNotifier {
  ControladorDeCorreccion(this._repositorio, this.empresaId, this.ventaId, {String Function() nuevoId = idNuevo})
    : _id = nuevoId();

  final RepositorioDeNotas _repositorio;
  final String empresaId;
  final String ventaId;
  final String _id;

  VentaParaCorregir? venta;
  QueSeCorrige que = QueSeCorrige.productos;
  final Map<int, int> unidades = {};
  String? aviso;
  bool cargando = false;
  bool enviando = false;
  NotaEmitida? nota;
  bool _cerrado = false;

  Future<void> cargar() async {
    cargando = true;
    aviso = null;
    _avisar();
    final respuesta = await _repositorio.venta(empresaId, ventaId);
    if (_cerrado) return;
    switch (respuesta) {
      case Exito(:final valor):
        venta = valor;
        if (!valor.aprobada) aviso = 'Solo se corrige una factura que la DIAN ya aprobó.';
        if (valor.lineas.every((l) => l.unidadesEnteras == 0)) que = QueSeCorrige.todo;
      case Rechazo(:final mensaje):
        aviso = mensaje;
    }
    cargando = false;
    _avisar();
  }

  void elegir(QueSeCorrige nuevo) {
    que = nuevo;
    _avisar();
  }

  /// Cambia las unidades que vuelven de un producto, sin pasar de cero ni de lo vendido.
  void cambiar(LineaCorregible linea, int delta) {
    final nuevas = ((unidades[linea.orden] ?? 0) + delta).clamp(0, linea.unidadesEnteras);
    unidades[linea.orden] = nuevas;
    _avisar();
  }

  int unidadesDe(LineaCorregible linea) => unidades[linea.orden] ?? 0;

  bool get hayAlgoQueDevolver => unidades.values.any((u) => u > 0);

  /// Manda la nota. Devuelve true si quedó guardada.
  Future<bool> enviar(String motivo) async {
    final limpio = motivo.trim();
    if (limpio.length < motivoMinimo || limpio.length > motivoMaximo) {
      aviso = 'Cuenta en $motivoMinimo a $motivoMaximo letras por qué corriges la venta.';
      _avisar();
      return false;
    }
    if (que == QueSeCorrige.productos && !hayAlgoQueDevolver) {
      aviso = 'Elige cuántas unidades devolvieron.';
      _avisar();
      return false;
    }
    enviando = true;
    aviso = null;
    _avisar();
    final pedido = que == QueSeCorrige.todo
        ? Anulacion(id: _id, motivo: limpio)
        : Devolucion(id: _id, motivo: limpio, unidades: Map.of(unidades));
    final respuesta = await _repositorio.corregir(empresaId, ventaId, pedido);
    if (_cerrado) return false;
    enviando = false;
    switch (respuesta) {
      case Exito(:final valor):
        nota = valor;
      case Rechazo(:final mensaje):
        aviso = mensaje;
    }
    _avisar();
    return nota != null;
  }

  void _avisar() {
    if (!_cerrado) notifyListeners();
  }

  @override
  void dispose() {
    _cerrado = true;
    super.dispose();
  }
}
