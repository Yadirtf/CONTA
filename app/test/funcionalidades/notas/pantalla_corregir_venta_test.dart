import 'package:conta_app/funcionalidades/notas/dominio/notas.dart';
import 'package:conta_app/funcionalidades/notas/presentacion/pantalla_corregir_venta.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' show TextField;

import '../ventas/pantallas_de_venta_test.dart' show conTema;
import 'dobles.dart';

void main() {
  testWidgets('devolver una gaseosa hace la nota crédito y muestra su número', (tester) async {
    final api = RepositorioDeNotasFalso();
    await tester.pumpWidget(conTema(PantallaCorregirVenta(repositorio: api, empresaId: 'e1', ventaId: 'v1')));
    await tester.pumpAndSettle();
    expect(find.text('Factura SETP990000001'), findsOneWidget);
    await tester.tap(find.byTooltip('Una más de Gaseosa 400 ml'));
    await tester.enterText(find.byType(TextField), 'El cliente devolvió una gaseosa');
    await tester.tap(find.text('Hacer nota crédito'));
    await tester.pumpAndSettle();
    expect(find.text('Nota crédito electrónica NC1'), findsOneWidget);
    expect(api.pedidos.single, isA<Devolucion>());
    expect((api.pedidos.single as Devolucion).unidades, {1: 1});
  });

  testWidgets('anular toda la venta no pide productos', (tester) async {
    final api = RepositorioDeNotasFalso();
    await tester.pumpWidget(conTema(PantallaCorregirVenta(repositorio: api, empresaId: 'e1', ventaId: 'v1')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Anular toda la venta'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Una más de Gaseosa 400 ml'), findsNothing);
    await tester.enterText(find.byType(TextField), 'La venta se registró dos veces');
    await tester.tap(find.text('Hacer nota crédito'));
    await tester.pumpAndSettle();
    expect(api.pedidos.single, isA<Anulacion>());
  });

  testWidgets('una factura que la DIAN no ha aprobado no se corrige', (tester) async {
    final api = RepositorioDeNotasFalso()
      ..respuestaDeVenta = const Exito(VentaParaCorregir(id: 'v1', numero: 'SETP1', aprobada: false, lineas: []));
    await tester.pumpWidget(conTema(PantallaCorregirVenta(repositorio: api, empresaId: 'e1', ventaId: 'v1')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Solo se corrige una factura que la DIAN ya aprobó'), findsOneWidget);
    expect(find.text('Hacer nota crédito'), findsNothing);
  });
}
