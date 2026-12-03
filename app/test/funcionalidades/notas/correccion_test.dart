import 'package:conta_app/funcionalidades/notas/datos/repositorio_de_notas_http.dart';
import 'package:conta_app/funcionalidades/notas/dominio/notas.dart';
import 'package:conta_app/funcionalidades/notas/presentacion/controlador_de_correccion.dart';
import 'package:flutter_test/flutter_test.dart';

import 'dobles.dart';

void main() {
  test('la devolución manda solo órdenes y cantidades en texto, nunca montos', () {
    const pedido = Devolucion(id: 'n1', motivo: 'Devolvió una gaseosa', unidades: {1: 2, 2: 0});
    expect(pedido.aJson(), {
      'id': 'n1',
      'tipo': 'credito',
      'concepto': 'devolucion',
      'motivo': 'Devolvió una gaseosa',
      'lineas': [
        {'orden': 1, 'cantidad': '2'},
      ],
    });
    expect(const Anulacion(id: 'n2', motivo: 'Venta repetida').aJson()['lineas'], isEmpty);
  });

  test('lee la venta: solo una factura aceptada se puede corregir', () {
    final venta = ventaParaCorregirDeJson({
      'id': 'v1',
      'numero': 'SETP1',
      'estado': 'aceptada',
      'documento': 'factura',
      'lineas': [
        {'orden': 1, 'descripcion': 'Gaseosa', 'cantidad': '3', 'total': '7500.00'},
      ],
    });
    expect(venta.aprobada, isTrue);
    expect(venta.lineas.single.unidadesEnteras, 3);
    expect(ventaParaCorregirDeJson({'id': 'v', 'numero': 'EPOS1', 'estado': 'aceptada', 'documento': 'pos'}).aprobada, isFalse);
    expect(ventaParaCorregirDeJson({'id': 'v', 'numero': 'S1', 'estado': 'pendiente'}).aprobada, isFalse);
  });

  test('las unidades no bajan de cero ni pasan de lo vendido; lo vendido por peso no se devuelve por unidades', () async {
    final c = ControladorDeCorreccion(RepositorioDeNotasFalso(), 'e1', 'v1', nuevoId: () => 'n1');
    await c.cargar();
    final [gaseosa, queso] = c.venta!.lineas;
    for (var i = 0; i < 5; i++) {
      c.cambiar(gaseosa, 1);
    }
    expect(c.unidadesDe(gaseosa), 3);
    c.cambiar(gaseosa, -4);
    expect(c.unidadesDe(gaseosa), 0);
    c.cambiar(queso, 1);
    expect(c.unidadesDe(queso), 0);
  });

  test('pide un motivo y algo que devolver antes de llamar a la API, y reintenta con el mismo id', () async {
    final api = RepositorioDeNotasFalso()..respuestaDeCorreccion = const Rechazo(Rechazo.sinConexion, 'Sin conexión');
    final c = ControladorDeCorreccion(api, 'e1', 'v1', nuevoId: () => 'n1');
    await c.cargar();
    expect(await c.enviar('no'), isFalse);
    expect(c.aviso, contains('por qué'));
    expect(await c.enviar('Devolvió una gaseosa'), isFalse);
    expect(c.aviso, contains('unidades'));
    expect(api.pedidos, isEmpty);
    c.cambiar(c.venta!.lineas.first, 1);
    expect(await c.enviar('Devolvió una gaseosa'), isFalse);
    expect(c.aviso, 'Sin conexión');
    api.respuestaDeCorreccion = null;
    expect(await c.enviar('Devolvió una gaseosa'), isTrue);
    expect(api.pedidos.map((p) => p.id), ['n1', 'n1']);
    expect(c.nota?.numero, 'NC1');
  });
}
