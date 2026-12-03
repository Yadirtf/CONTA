import 'package:material_ui/material_ui.dart';

import '../../../nucleo/id_nuevo.dart';
import '../dominio/ventas.dart';
import 'resultado_de_la_venta.dart';

/// HU-06.05: guarda en el celular una venta que no pudo salir por falta de señal. null si no se pudo guardar.
typedef GuardarSinSenal = Future<VentaEnEspera?> Function(String empresaId, PedidoDeVenta pedido);

/// La venta en curso (HU-06.01): el carrito, cómo paga y a quién. Lo comparten «Vender» y «Cobrar».
/// El id del pedido se conserva mientras el pedido no cambie: si el envío falla y se vuelve a tocar «Confirmar»,
/// la API reconoce el mismo pedido y no crea otra venta ni gasta otro número.
class ControladorDeVenta extends ChangeNotifier {
  ControladorDeVenta(this._repositorio, this.empresaId, {this._nuevoId = idNuevo, this._guardarSinSenal}) {
    _id = _nuevoId();
  }

  final RepositorioDeVentas _repositorio;
  final String empresaId;
  final String Function() _nuevoId;
  final GuardarSinSenal? _guardarSinSenal;
  late String _id;

  Carrito carrito = const Carrito();
  MedioDePago medioDePago = MedioDePago.efectivo;
  CompradorDeLaVenta? comprador;

  /// HU-06.02: sin comprador, el cliente puede pedir factura en vez del tiquete POS.
  bool pideFactura = false;
  bool enviando = false;
  String? aviso;

  void agregar(ArticuloEnVenta articulo) => _cambiarPedido(() => carrito = carrito.agregar(articulo));

  void cambiarCantidad(ArticuloEnVenta articulo, int cantidad) =>
      _cambiarPedido(() => carrito = carrito.cambiar(articulo, cantidad));

  void elegirMedio(MedioDePago medio) => _cambiarPedido(() => medioDePago = medio);

  /// null vuelve a consumidor final.
  void elegirComprador(CompradorDeLaVenta? elegido) => _cambiarPedido(() => comprador = elegido);

  void pedirFactura(bool pide) => _cambiarPedido(() => pideFactura = pide);

  /// Toque 3. Devuelve la venta guardada (en la API o, sin señal, en el celular), o null con el aviso para la persona.
  Future<ResultadoDeLaVenta?> confirmar() async {
    if (enviando || carrito.vacio) return null;
    enviando = true;
    aviso = null;
    notifyListeners();
    final pedido = PedidoDeVenta(
      id: _id,
      carrito: carrito,
      medioDePago: medioDePago,
      comprador: comprador,
      pideFactura: pideFactura,
    );
    final respuesta = await _repositorio.registrar(empresaId, pedido);
    switch (respuesta) {
      case Exito(:final valor):
        enviando = false;
        _empezarOtra();
        notifyListeners();
        return VentaRegistrada(valor);
      case Rechazo(codigo: Rechazo.sinConexion) when _guardarSinSenal != null:
        // Mismo id: si la petición sí llegó y solo se perdió la respuesta, la API devolverá la misma venta.
        final enEspera = await _guardarSinSenal(empresaId, pedido);
        enviando = false;
        if (enEspera == null) {
          aviso = 'No hay señal y no pudimos guardar la venta en el celular. No la entregues como vendida.';
          notifyListeners();
          return null;
        }
        _empezarOtra();
        notifyListeners();
        return VentaGuardadaSinSenal(enEspera);
      case Rechazo(:final codigo, :final mensaje):
        enviando = false;
        // Ese id ya es de otra venta (no debería pasar): el siguiente intento va con uno nuevo.
        if (codigo == 'venta.id-en-uso') _id = _nuevoId();
        aviso = mensaje;
        notifyListeners();
        return null;
    }
  }

  void _empezarOtra() {
    carrito = const Carrito();
    medioDePago = MedioDePago.efectivo;
    comprador = null;
    pideFactura = false;
    aviso = null;
    _id = _nuevoId();
  }

  void _cambiarPedido(void Function() cambio) {
    if (enviando) return;
    cambio();
    _id = _nuevoId();
    aviso = null;
    notifyListeners();
  }
}
