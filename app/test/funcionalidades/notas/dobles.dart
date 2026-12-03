import 'package:conta_app/funcionalidades/notas/dominio/notas.dart';

/// La API de notas de mentiras: devuelve la venta fijada y guarda los pedidos que recibe.
class RepositorioDeNotasFalso implements RepositorioDeNotas {
  Respuesta<VentaParaCorregir> respuestaDeVenta = const Exito(
    VentaParaCorregir(
      id: 'v1',
      numero: 'SETP990000001',
      aprobada: true,
      lineas: [
        LineaCorregible(orden: 1, descripcion: 'Gaseosa 400 ml', cantidad: '3', total: '7500.00'),
        LineaCorregible(orden: 2, descripcion: 'Queso', cantidad: '0.5', total: '9000.00'),
      ],
    ),
  );
  Respuesta<NotaEmitida>? respuestaDeCorreccion;
  final List<PedidoDeCorreccion> pedidos = [];

  @override
  Future<Respuesta<VentaParaCorregir>> venta(String empresaId, String ventaId) async => respuestaDeVenta;

  @override
  Future<Respuesta<NotaEmitida>> corregir(String empresaId, String ventaId, PedidoDeCorreccion pedido) async {
    pedidos.add(pedido);
    return respuestaDeCorreccion ??
        Exito(
          NotaEmitida(
            id: pedido.id,
            numero: 'NC1',
            nombreDelDocumento: 'Nota crédito electrónica',
            total: '2500.00',
            mensaje: 'Guardada. Se está enviando a la DIAN.',
          ),
        );
  }
}
