// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

import '../../../nucleo/respuesta.dart';
import 'correccion.dart';

export '../../../nucleo/pesos.dart';
export '../../../nucleo/respuesta.dart';
export 'correccion.dart';

/// Contrato con la API de notas (HU-06.03). Todo se pide dentro de un negocio (X-Empresa).
abstract interface class RepositorioDeNotas {
  /// La venta con sus productos, para elegir qué se devuelve.
  Future<Respuesta<VentaParaCorregir>> venta(String empresaId, String ventaId);

  /// Guarda la nota crédito y la deja en camino a la DIAN. Con el mismo id y el mismo pedido devuelve la misma.
  Future<Respuesta<NotaEmitida>> corregir(String empresaId, String ventaId, PedidoDeCorreccion pedido);
}
