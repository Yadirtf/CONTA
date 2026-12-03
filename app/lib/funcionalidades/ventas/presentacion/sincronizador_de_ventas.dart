import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../dominio/ventas.dart';

/// HU-06.05 (ADR-0020): guarda en el celular las ventas cobradas sin internet y las manda solas, en el orden en que
/// se cobraron, cuando vuelve la señal. Vive en la composición, no en una pantalla: sigue aunque se cambie de negocio.
/// Una venta solo sale de la cola cuando la API la recibió; nunca se borra a mano.
class SincronizadorDeVentas extends ChangeNotifier {
  SincronizadorDeVentas(
    this._repositorio,
    this._almacen, {
    required this._celular,
    required this._nuevoDispositivo,
    DateTime Function()? reloj,
    this.esperas = const [
      Duration(seconds: 15),
      Duration(seconds: 30),
      Duration(minutes: 1),
      Duration(minutes: 2),
      Duration(minutes: 5),
    ],
    Timer Function(Duration, void Function())? programar,
  }) : _reloj = reloj ?? DateTime.now,
       _programar = programar ?? Timer.new;

  final RepositorioDeVentas _repositorio;
  final AlmacenDelCuaderno _almacen;
  final String? Function() _celular;
  final String Function() _nuevoDispositivo;
  final DateTime Function() _reloj;

  /// Entre reintentos automáticos mientras no hay señal; la última se repite.
  final List<Duration> esperas;
  final Timer Function(Duration, void Function()) _programar;

  CuadernoSinConexion? _cuaderno;
  Future<void> _turno = Future.value();
  Timer? _temporizador;
  int _fallasSeguidas = 0;
  bool _cerrado = false;

  /// El cuaderno guardado no se pudo leer: no se vende sin señal hasta revisarlo (nunca se escribe uno vacío encima).
  bool ilegible = false;

  /// El número fiscal con que salió cada recibo provisional enviado en esta sesión de la app.
  final enviadas = <String, String>{};

  List<VentaEnEspera> pendientesDe(String empresaId) => _cuaderno?.de(empresaId) ?? const [];

  /// Lee el cuaderno (o lo crea con un dispositivo nuevo) e intenta enviar lo que haya.
  Future<void> abrir() => _cargar().then((_) => enviar());

  Future<void> _cargar() => _enFila(() async {
    if (_cuaderno != null) return;
    try {
      _cuaderno = await _almacen.leer();
      if (_cuaderno == null) {
        final nuevo = CuadernoSinConexion(dispositivo: _nuevoDispositivo());
        await _almacen.guardar(nuevo);
        _cuaderno = nuevo;
      }
    } on Object {
      ilegible = true;
    }
    _avisar();
  });

  /// Anota una venta cobrada sin señal. null si no se pudo guardar (cuaderno lleno o ilegible, o sin sesión): la
  /// pantalla lo dice y la venta no se da por hecha.
  Future<VentaEnEspera?> guardar(String empresaId, PedidoDeVenta pedido) async {
    await _cargar();
    VentaEnEspera? anotada;
    await _enFila(() async {
      final cuaderno = _cuaderno;
      final celular = _celular();
      if (cuaderno == null || celular == null) return;
      final resultado = cuaderno.anotar(empresaId: empresaId, celular: celular, pedido: pedido, ahora: _reloj());
      if (resultado == null) return;
      final (nuevo, venta) = resultado;
      try {
        await _almacen.guardar(nuevo);
      } on Object {
        return;
      }
      _cuaderno = nuevo;
      anotada = venta;
      _avisar();
    });
    _programarReintento();
    return anotada;
  }

  /// Manda, en orden, las ventas que esperan y son de la sesión actual. Con `reintentar`, también las que tuvieron
  /// un problema en ese negocio (la persona tocó «Reintentar»).
  Future<void> enviar({String? reintentar}) => _enFila(() async {
    _temporizador?.cancel();
    final cuaderno = _cuaderno;
    final celular = _celular();
    if (cuaderno == null || celular == null || _cerrado) return;
    if (reintentar != null) await _cambiar(cuaderno.sinProblemas(reintentar));
    for (final venta in List.of(_cuaderno!.pendientes)) {
      if (venta.problema != null || venta.celular != celular) continue;
      final respuesta = await _repositorio.registrar(venta.empresaId, venta.pedido);
      if (_cerrado) return;
      switch (respuesta) {
        case Exito(:final valor):
          _fallasSeguidas = 0;
          enviadas[venta.provisional] = valor.numero;
          await _cambiar(_cuaderno!.enviada(venta.id));
        case Rechazo(:final codigo, :final mensaje):
          // Sin señal, sin sesión o el servidor caído: se para la vuelta y se reintenta después, en el mismo orden.
          if (_esPasajero(codigo)) {
            _fallasSeguidas++;
            return;
          }
          await _cambiar(_cuaderno!.conProblema(venta.id, mensaje));
      }
    }
  }).whenComplete(_programarReintento);

  static bool _esPasajero(String codigo) =>
      codigo == Rechazo.sinConexion || codigo == 'acceso.sin-sesion' || codigo == 'desconocido';

  Future<void> _cambiar(CuadernoSinConexion nuevo) async {
    await _almacen.guardar(nuevo);
    _cuaderno = nuevo;
    _avisar();
  }

  void _programarReintento() {
    _temporizador?.cancel();
    final hayEsperando = _cuaderno?.pendientes.any((v) => v.problema == null) ?? false;
    if (_cerrado || !hayEsperando || esperas.isEmpty) return;
    final espera = esperas[_fallasSeguidas.clamp(0, esperas.length - 1)];
    _temporizador = _programar(espera, () => unawaited(enviar()));
  }

  /// Una cosa a la vez: dos vueltas nunca mandan la misma venta en paralelo ni pisan el cuaderno.
  Future<void> _enFila(Future<void> Function() trabajo) {
    final siguiente = _turno.then((_) => trabajo());
    _turno = siguiente.catchError((Object _) {});
    return siguiente;
  }

  void _avisar() {
    if (!_cerrado) notifyListeners();
  }

  @override
  void dispose() {
    _cerrado = true;
    _temporizador?.cancel();
    super.dispose();
  }
}
