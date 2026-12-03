import 'dart:async';

import 'package:conta_app/funcionalidades/ventas/dominio/ventas.dart';
import 'package:conta_app/funcionalidades/ventas/presentacion/pantalla_vender.dart';
import 'package:conta_app/funcionalidades/ventas/presentacion/sincronizador_de_ventas.dart';
import 'package:conta_app/nucleo/tema/tema_conta.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'dobles.dart';

// HU-06.05 (ADR-0020): vender en modo avión. Las ventas esperan en el celular y salen solas, en orden, al volver la
// señal; nunca se mandan dos veces ni se pierden por un rechazo.

class _Programados {
  final esperas = <Duration>[];
  final _pendientes = <void Function()>[];
  Timer programar(Duration espera, void Function() accion) {
    esperas.add(espera);
    _pendientes.add(accion);
    return Timer(const Duration(days: 365), () {});
  }
}

PedidoDeVenta _pedido(String id) =>
    PedidoDeVenta(id: id, carrito: const Carrito().agregar(gaseosa), medioDePago: MedioDePago.efectivo);

void main() {
  late RepositorioDeVentasFalso api;
  late AlmacenDelCuadernoEnMemoria almacen;
  late _Programados programados;
  String? celular;

  SincronizadorDeVentas nuevo() => SincronizadorDeVentas(
    api,
    almacen,
    celular: () => celular,
    nuevoDispositivo: () => 'C0FFEE01',
    reloj: () => DateTime.utc(2026, 12, 3, 15),
    programar: programados.programar,
  );

  setUp(() {
    api = RepositorioDeVentasFalso()..sinSenal = true;
    almacen = AlmacenDelCuadernoEnMemoria();
    programados = _Programados();
    celular = '+573001';
  });

  test('10 ventas en modo avión quedan guardadas y salen en orden, con consecutivos seguidos, al volver la señal', () async {
    final s = nuevo();
    await s.abrir();
    for (var i = 1; i <= 10; i++) {
      expect((await s.guardar('e1', _pedido('v$i')))?.provisional, 'P-C0FFEE01-${i.toString().padLeft(4, '0')}');
    }
    expect(s.pendientesDe('e1'), hasLength(10));
    expect(almacen.guardado!.pendientes, hasLength(10));
    expect(programados.esperas, isNotEmpty);

    api.sinSenal = false;
    await s.enviar();
    expect(api.pedidos.map((p) => p.id), [for (var i = 1; i <= 10; i++) 'v$i']);
    expect(api.pedidos.map((p) => p.sinConexion!.secuencia), [for (var i = 1; i <= 10; i++) i]);
    expect(s.enviadas['P-C0FFEE01-0001'], 'SETP990000000');
    expect(s.enviadas['P-C0FFEE01-0010'], 'SETP990000009');
    expect(s.pendientesDe('e1'), isEmpty);
    expect(almacen.guardado!.pendientes, isEmpty);
    // Reenviar no manda nada otra vez.
    await s.enviar();
    expect(api.pedidos, hasLength(10));
  });

  test('si la señal se cae a mitad de camino, para y sigue después desde la que faltaba', () async {
    final s = nuevo();
    await s.abrir();
    for (final id in ['v1', 'v2', 'v3']) {
      await s.guardar('e1', _pedido(id));
    }
    api.sinSenal = false;
    api.rechazoAlRegistrar = null;
    // La primera sale; la segunda se encuentra sin señal.
    var llamadas = 0;
    final respaldo = api;
    final intermitente = _Intermitente(respaldo, () => ++llamadas == 2);
    final s2 = SincronizadorDeVentas(
      intermitente,
      almacen,
      celular: () => celular,
      nuevoDispositivo: () => 'C0FFEE01',
      programar: programados.programar,
    );
    await s2.abrir();
    expect(respaldo.pedidos.map((p) => p.id), ['v1']);
    expect(s2.pendientesDe('e1').map((v) => v.id), ['v2', 'v3']);
    await s2.enviar();
    expect(respaldo.pedidos.map((p) => p.id), ['v1', 'v2', 'v3']);
  });

  test('un rechazo de la API la marca con su motivo, no la borra y no frena a las demás', () async {
    final s = nuevo();
    await s.abrir();
    await s.guardar('e1', _pedido('v1'));
    await s.guardar('e1', _pedido('v2'));
    api.sinSenal = false;
    api.rechazoAlRegistrar = const Rechazo('venta.producto-no-encontrado', 'Uno de los productos ya no está');
    await s.enviar();
    expect(s.pendientesDe('e1').single.problema, 'Uno de los productos ya no está');
    expect(api.pedidos.map((p) => p.id), ['v1', 'v2']);
    // Sola no se reintenta; con «Reintentar» sí.
    await s.enviar();
    expect(api.pedidos, hasLength(2));
    await s.enviar(reintentar: 'e1');
    expect(s.pendientesDe('e1'), isEmpty);
  });

  test('solo la sesión que cobró envía sus ventas', () async {
    final s = nuevo();
    await s.abrir();
    await s.guardar('e1', _pedido('v1'));
    celular = '+573999';
    api.sinSenal = false;
    await s.enviar();
    expect(api.pedidos, isEmpty);
    celular = '+573001';
    await s.enviar();
    expect(api.pedidos.single.id, 'v1');
  });

  test('un cuaderno ilegible no se pisa: no se vende sin señal y se avisa', () async {
    almacen.ilegible = true;
    final s = nuevo();
    await s.abrir();
    expect(s.ilegible, isTrue);
    expect(await s.guardar('e1', _pedido('v1')), isNull);
    expect(almacen.escrituras, 0);
  });

  test('si el almacén no guarda, la venta no se da por hecha', () async {
    final s = nuevo();
    await s.abrir();
    almacen.fallaAlGuardar = true;
    expect(await s.guardar('e1', _pedido('v1')), isNull);
    expect(s.pendientesDe('e1'), isEmpty);
  });

  test('sin sesión no se anota', () async {
    celular = null;
    final s = nuevo();
    await s.abrir();
    expect(await s.guardar('e1', _pedido('v1')), isNull);
  });

  testWidgets('sin señal, «Confirmar» guarda la venta y muestra el recibo provisional', (tester) async {
    final s = nuevo();
    await s.abrir();
    await tester.pumpWidget(
      MaterialApp(
        theme: TemaConta.claro,
        home: PantallaVender(
          repositorio: api,
          empresaId: 'e1',
          buscarArticulos: buscarFijo,
          cola: colaDePrueba(api, CompartidorFalso()),
          sincronizador: s,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Gaseosa 400 ml'));
    await tester.pump();
    await tester.tap(find.text('Cobrar \$ 2.500 · 1 producto'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirmar venta · \$ 2.500'));
    await tester.pumpAndSettle();
    expect(find.text('Recibo P-C0FFEE01-0001'), findsOneWidget);
    expect(find.textContaining('su factura sale sola cuando vuelva'), findsOneWidget);
    await tester.tap(find.text('Nueva venta'));
    await tester.pumpAndSettle();
    expect(find.textContaining('1 venta guardada sin internet'), findsOneWidget);
    s.dispose();
  });
}

/// Una API que se queda sin señal cuando `cortar` dice.
class _Intermitente implements RepositorioDeVentas {
  _Intermitente(this._real, this._cortar);
  final RepositorioDeVentasFalso _real;
  final bool Function() _cortar;

  @override
  Future<Respuesta<VentaEmitida>> registrar(String empresaId, PedidoDeVenta pedido) =>
      _cortar() ? Future.value(const Rechazo(Rechazo.sinConexion, 'Sin conexión')) : _real.registrar(empresaId, pedido);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
