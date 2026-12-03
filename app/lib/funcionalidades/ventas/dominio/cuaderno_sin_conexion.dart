// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

import 'venta.dart';
import 'venta_en_espera.dart';
import 'venta_sin_conexion.dart';

/// HU-06.05: el cuaderno del celular para vender sin internet. Lleva la serie de números provisionales (nunca baja
/// ni salta) y las ventas que esperan señal, en el orden en que se cobraron. Inmutable: cada cambio devuelve otro.
final class CuadernoSinConexion {
  CuadernoSinConexion({required this.dispositivo, this.ultimaSecuencia = 0, List<VentaEnEspera> pendientes = const []})
    : pendientes = List.unmodifiable(pendientes) {
    if (!DatosSinConexion.formatoDelDispositivo.hasMatch(dispositivo)) throw ArgumentError.value(dispositivo, 'dispositivo');
    if (ultimaSecuencia < 0) throw ArgumentError.value(ultimaSecuencia, 'ultimaSecuencia');
  }

  /// Tope de ventas esperando: la cola cabe en el almacén cifrado y nadie acumula días sin enviar.
  static const maximoDePendientes = 200;

  /// La API acepta hasta este número en la serie.
  static const maximaSecuencia = 999999;

  final String dispositivo;
  final int ultimaSecuencia;
  final List<VentaEnEspera> pendientes;

  bool get lleno => pendientes.length >= maximoDePendientes || ultimaSecuencia >= maximaSecuencia;

  /// Las de un negocio, en orden de cobro.
  List<VentaEnEspera> de(String empresaId) => [for (final v in pendientes) if (v.empresaId == empresaId) v];

  /// Anota la venta con el siguiente número provisional. Devuelve el cuaderno nuevo y la venta anotada, o null si el
  /// cuaderno está lleno. Si el mismo pedido ya estaba (un doble toque), lo devuelve sin gastar otro número.
  (CuadernoSinConexion, VentaEnEspera)? anotar({
    required String empresaId,
    required String celular,
    required PedidoDeVenta pedido,
    required DateTime ahora,
  }) {
    final previa = pendientes.where((v) => v.id == pedido.id).firstOrNull;
    if (previa != null) return (this, previa);
    if (lleno) return null;
    final secuencia = ultimaSecuencia + 1;
    final venta = VentaEnEspera(
      empresaId: empresaId,
      celular: celular,
      pedido: PedidoDeVenta(
        id: pedido.id,
        carrito: pedido.carrito,
        medioDePago: pedido.medioDePago,
        comprador: pedido.comprador,
        pideFactura: pedido.pideFactura,
        sinConexion: DatosSinConexion(dispositivo: dispositivo, secuencia: secuencia, vendidaEn: ahora.toUtc()),
      ),
    );
    return (_con(secuencia, [...pendientes, venta]), venta);
  }

  /// La API la recibió: sale de la cola.
  CuadernoSinConexion enviada(String ventaId) => _con(ultimaSecuencia, [for (final v in pendientes) if (v.id != ventaId) v]);

  /// La API no la recibió por una razón que la persona tiene que ver. Queda en la cola, marcada.
  CuadernoSinConexion conProblema(String ventaId, String mensaje) =>
      _con(ultimaSecuencia, [for (final v in pendientes) v.id == ventaId ? v.conProblema(mensaje) : v]);

  /// La persona pidió reintentar: las marcadas vuelven a esperar.
  CuadernoSinConexion sinProblemas(String empresaId) => _con(ultimaSecuencia, [
    for (final v in pendientes) v.empresaId == empresaId ? v.conProblema(null) : v,
  ]);

  CuadernoSinConexion _con(int secuencia, List<VentaEnEspera> nuevas) =>
      CuadernoSinConexion(dispositivo: dispositivo, ultimaSecuencia: secuencia, pendientes: nuevas);
}

/// Dónde vive el cuaderno: el almacén cifrado del teléfono. La composición pone la implementación.
abstract interface class AlmacenDelCuaderno {
  /// null si todavía no hay cuaderno en este celular.
  Future<CuadernoSinConexion?> leer();
  Future<void> guardar(CuadernoSinConexion cuaderno);
}
