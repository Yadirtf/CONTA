// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

import 'venta.dart';

/// HU-06.05: una venta cobrada sin internet que espera en el celular. Nunca se borra a mano: sale de la cola solo
/// cuando la API la recibe (y entonces ya tiene su factura).
final class VentaEnEspera {
  const VentaEnEspera({required this.empresaId, required this.celular, required this.pedido, this.problema});

  final String empresaId;

  /// Quién la cobró. Solo esa misma sesión la envía: otra persona en el mismo celular no la firma como suya.
  final String celular;

  /// El mismo pedido, con el mismo id: si la API ya la tenía, devuelve la misma venta.
  final PedidoDeVenta pedido;

  /// Por qué la API no la recibió (por ejemplo, un producto que ya no existe). Con problema no se reintenta sola.
  final String? problema;

  String get id => pedido.id;

  /// El recibo que se le mostró al cliente.
  String get provisional => pedido.sinConexion!.provisional;

  VentaEnEspera conProblema(String? mensaje) =>
      VentaEnEspera(empresaId: empresaId, celular: celular, pedido: pedido, problema: mensaje);
}
