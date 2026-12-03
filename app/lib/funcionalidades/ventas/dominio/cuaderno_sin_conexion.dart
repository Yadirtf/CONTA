// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

import 'venta.dart';
import 'venta_en_espera.dart';
import 'venta_sin_conexion.dart';

/// HU-06.05: el cuaderno del celular para vender sin internet. Lleva una serie de números provisionales por persona
/// (nunca baja ni salta; la API la guarda a nombre de quien cobró) y las ventas que esperan señal, en el orden en que
/// se cobraron. Inmutable: cada cambio devuelve otro.
final class CuadernoSinConexion {
  CuadernoSinConexion({
    required this.dispositivo,
    Map<String, int> ultimas = const {},
    List<VentaEnEspera> pendientes = const [],
  }) : ultimas = Map.unmodifiable(ultimas),
       pendientes = List.unmodifiable(pendientes) {
    if (!DatosSinConexion.formatoDelDispositivo.hasMatch(dispositivo)) throw ArgumentError.value(dispositivo, 'dispositivo');
    if (ultimas.values.any((n) => n < 0)) throw ArgumentError.value(ultimas, 'ultimas');
  }

  /// Tope de ventas esperando de una persona: la cola cabe en el almacén cifrado y nadie acumula días sin enviar.
  /// Es por persona: lo que deje otra persona en este celular no le impide vender sin señal.
  static const maximoDePendientes = 200;

  /// La API acepta hasta este número en la serie.
  static const maximaSecuencia = 999999;

  final String dispositivo;

  /// El último número provisional de cada persona (por su celular) en este teléfono.
  final Map<String, int> ultimas;
  final List<VentaEnEspera> pendientes;

  int ultimaDe(String celular) => ultimas[celular] ?? 0;

  bool llenoPara(String celular) =>
      pendientes.where((v) => v.celular == celular).length >= maximoDePendientes || ultimaDe(celular) >= maximaSecuencia;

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
    if (llenoPara(celular)) return null;
    final secuencia = ultimaDe(celular) + 1;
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
    return (_con({...ultimas, celular: secuencia}, [...pendientes, venta]), venta);
  }

  /// La API la recibió: sale de la cola.
  CuadernoSinConexion enviada(String ventaId) => _con(ultimas, [for (final v in pendientes) if (v.id != ventaId) v]);

  /// La API no la recibió por una razón que la persona tiene que ver. Queda en la cola, marcada.
  CuadernoSinConexion conProblema(String ventaId, String mensaje) =>
      _con(ultimas, [for (final v in pendientes) v.id == ventaId ? v.conProblema(mensaje) : v]);

  /// La persona pidió reintentar: las marcadas vuelven a esperar.
  CuadernoSinConexion sinProblemas(String empresaId) => _con(ultimas, [
    for (final v in pendientes) v.empresaId == empresaId ? v.conProblema(null) : v,
  ]);

  CuadernoSinConexion _con(Map<String, int> nuevasUltimas, List<VentaEnEspera> nuevas) =>
      CuadernoSinConexion(dispositivo: dispositivo, ultimas: nuevasUltimas, pendientes: nuevas);
}

/// Dónde vive el cuaderno: el almacén cifrado del teléfono. La composición pone la implementación.
abstract interface class AlmacenDelCuaderno {
  /// null si todavía no hay cuaderno en este celular.
  Future<CuadernoSinConexion?> leer();
  Future<void> guardar(CuadernoSinConexion cuaderno);
}
