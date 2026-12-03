// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

/// Un producto de la factura que se puede devolver: su orden en la factura, cuánto se vendió y por cuánto.
final class LineaCorregible {
  const LineaCorregible({required this.orden, required this.descripcion, required this.cantidad, required this.total});

  final int orden;
  final String descripcion;

  /// En texto, como la manda la API («3», «0.5»).
  final String cantidad;
  final String total;

  /// Las unidades enteras que se pueden devolver desde la app. Una cantidad con decimales (kilos, litros) no se
  /// devuelve por unidades: se anula la venta o se corrige en modo contador.
  int get unidadesEnteras {
    final n = int.tryParse(cantidad);
    return n == null || n < 0 ? 0 : n;
  }
}

/// La venta que se va a corregir.
final class VentaParaCorregir {
  const VentaParaCorregir({required this.id, required this.numero, required this.aprobada, required this.lineas});

  final String id;
  final String numero;

  /// Solo una factura que la DIAN aprobó se corrige con nota.
  final bool aprobada;
  final List<LineaCorregible> lineas;
}

/// Qué se pide: anular toda la venta o devolver unidades de algunos productos. El motivo va a la DIAN.
sealed class PedidoDeCorreccion {
  const PedidoDeCorreccion({required this.id, required this.motivo});

  /// Lo pone la app: repetir el envío no crea dos notas.
  final String id;
  final String motivo;

  /// Lo que se manda a la API: solo órdenes y cantidades, nunca montos.
  Map<String, Object?> aJson();
}

final class Anulacion extends PedidoDeCorreccion {
  const Anulacion({required super.id, required super.motivo});

  @override
  Map<String, Object?> aJson() => {'id': id, 'tipo': 'credito', 'concepto': 'anulacion', 'motivo': motivo, 'lineas': const []};
}

final class Devolucion extends PedidoDeCorreccion {
  const Devolucion({required super.id, required super.motivo, required this.unidades});

  /// Unidades devueltas por orden de la factura. Solo las que son más de cero.
  final Map<int, int> unidades;

  @override
  Map<String, Object?> aJson() => {
    'id': id,
    'tipo': 'credito',
    'concepto': 'devolucion',
    'motivo': motivo,
    'lineas': [
      for (final MapEntry(:key, :value) in unidades.entries)
        if (value > 0) {'orden': key, 'cantidad': '$value'},
    ],
  };
}

/// La nota que quedó guardada, con palabras del modo simple escritas por la API.
final class NotaEmitida {
  const NotaEmitida({required this.id, required this.numero, required this.nombreDelDocumento, required this.total, required this.mensaje});

  final String id;

  /// «NC1».
  final String numero;
  final String nombreDelDocumento;
  final String total;
  final String mensaje;
}

/// Largo del motivo que acepta la API.
const motivoMinimo = 5;
const motivoMaximo = 200;
