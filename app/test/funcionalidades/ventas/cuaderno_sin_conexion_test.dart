import 'dart:convert';

import 'package:conta_app/funcionalidades/ventas/datos/cuaderno_de_json.dart';
import 'package:conta_app/funcionalidades/ventas/datos/venta_de_json.dart';
import 'package:conta_app/funcionalidades/ventas/dominio/ventas.dart';
import 'package:flutter_test/flutter_test.dart';

import 'dobles.dart';

// HU-06.05 (ADR-0020): el cuaderno del celular para vender sin internet y cómo viaja a la API.

final _ahora = DateTime.utc(2026, 12, 3, 15, 4, 5, 123);

PedidoDeVenta _pedido(String id) =>
    PedidoDeVenta(id: id, carrito: const Carrito().agregar(gaseosa).agregar(gaseosa), medioDePago: MedioDePago.efectivo);

void main() {
  group('CuadernoSinConexion', () {
    test('anota con números provisionales seguidos y en orden de cobro', () {
      var cuaderno = CuadernoSinConexion(dispositivo: 'A1B2C3D4');
      for (final id in ['v1', 'v2', 'v3']) {
        cuaderno = cuaderno.anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido(id), ahora: _ahora)!.$1;
      }
      expect(cuaderno.pendientes.map((v) => v.provisional), ['P-A1B2C3D4-0001', 'P-A1B2C3D4-0002', 'P-A1B2C3D4-0003']);
      expect(cuaderno.ultimaDe('+573001'), 3);
    });

    test('el mismo pedido dos veces (doble toque) no gasta otro número', () {
      final (uno, primera) = CuadernoSinConexion(dispositivo: 'A1B2C3D4')
          .anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('v1'), ahora: _ahora)!;
      final (dos, otra) = uno.anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('v1'), ahora: _ahora)!;
      expect(otra.provisional, primera.provisional);
      expect(dos.ultimaDe('+573001'), 1);
    });

    test('la serie nunca baja: enviar o marcar un problema no devuelve números', () {
      var cuaderno = CuadernoSinConexion(dispositivo: 'A1B2C3D4');
      cuaderno = cuaderno.anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('v1'), ahora: _ahora)!.$1;
      cuaderno = cuaderno.anotar(empresaId: 'e2', celular: '+573001', pedido: _pedido('v2'), ahora: _ahora)!.$1;
      cuaderno = cuaderno.enviada('v1').conProblema('v2', 'Ese producto ya no está');
      expect(cuaderno.ultimaDe('+573001'), 2);
      expect(cuaderno.de('e1'), isEmpty);
      expect(cuaderno.de('e2').single.problema, 'Ese producto ya no está');
      expect(cuaderno.sinProblemas('e2').de('e2').single.problema, isNull);
      final (_, tercera) = cuaderno.anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('v3'), ahora: _ahora)!;
      expect(tercera.provisional, 'P-A1B2C3D4-0003');
    });

    test('lleno para una persona, no le anota más; otra persona del mismo celular sí vende (B7)', () {
      var cuaderno = CuadernoSinConexion(dispositivo: 'A1B2C3D4');
      for (var i = 0; i < CuadernoSinConexion.maximoDePendientes; i++) {
        cuaderno = cuaderno.anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('v$i'), ahora: _ahora)!.$1;
      }
      expect(cuaderno.anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('otra'), ahora: _ahora), isNull);
      expect(cuaderno.anotar(empresaId: 'e1', celular: '+573002', pedido: _pedido('otra'), ahora: _ahora), isNotNull);
    });

    test('A1: cada persona del celular lleva su serie, como la guarda la API a nombre de quien cobró', () {
      var cuaderno = CuadernoSinConexion(dispositivo: 'A1B2C3D4');
      final provisionales = <String>[];
      for (final (id, celular) in [('v1', '+573001'), ('v2', '+573002'), ('v3', '+573001')]) {
        final (nuevo, venta) = cuaderno.anotar(empresaId: 'e1', celular: celular, pedido: _pedido(id), ahora: _ahora)!;
        cuaderno = nuevo;
        provisionales.add(venta.provisional);
      }
      expect(provisionales, ['P-A1B2C3D4-0001', 'P-A1B2C3D4-0001', 'P-A1B2C3D4-0002']);
      expect(cuaderno.ultimas, {'+573001': 2, '+573002': 1});
    });

    test('rechaza un dispositivo que la API no aceptaría', () {
      expect(() => CuadernoSinConexion(dispositivo: 'a1b2c3d4'), throwsArgumentError);
      expect(() => CuadernoSinConexion(dispositivo: 'A1B2'), throwsArgumentError);
    });
  });

  group('cuaderno en JSON', () {
    test('ida y vuelta conserva el pedido, la serie y el problema', () {
      var cuaderno = CuadernoSinConexion(dispositivo: 'A1B2C3D4');
      cuaderno = cuaderno.anotar(
        empresaId: 'e1',
        celular: '+573001',
        pedido: PedidoDeVenta(
          id: 'v1',
          carrito: const Carrito().agregar(gaseosa).agregar(arroz),
          medioDePago: MedioDePago.transferencia,
          comprador: const CompradorDeLaVenta(id: 'c1', nombre: 'Rosa'),
          pideFactura: true,
        ),
        ahora: _ahora,
      )!.$1.conProblema('v1', 'Revisa');
      final leido = cuadernoDeJson(jsonDecode(jsonEncode(jsonDeCuaderno(cuaderno))));
      final venta = leido.pendientes.single;
      expect(leido.dispositivo, 'A1B2C3D4');
      expect(leido.ultimaDe('+573001'), 1);
      expect(venta.problema, 'Revisa');
      expect(jsonDePedido(venta.pedido), jsonDePedido(cuaderno.pendientes.single.pedido));
    });

    test('un texto que no es un cuaderno lanza: nunca se toma por uno vacío', () {
      expect(() => cuadernoDeJson({'version': 2}), throwsFormatException);
      expect(() => cuadernoDeJson({'version': 1, 'dispositivo': 'A1B2C3D4'}), throwsFormatException);
      expect(() => cuadernoDeJson('basura'), throwsFormatException);
    });
  });

  test('el pedido sin señal viaja con su número provisional y la hora en milisegundos UTC', () {
    final pedido = CuadernoSinConexion(dispositivo: 'A1B2C3D4')
        .anotar(empresaId: 'e1', celular: '+573001', pedido: _pedido('v1'), ahora: _ahora)!
        .$2
        .pedido;
    expect(jsonDePedido(pedido)['sinConexion'], {
      'dispositivo': 'A1B2C3D4',
      'secuencia': 1,
      'vendidaEn': '2026-12-03T15:04:05.123Z',
    });
    expect(jsonDePedido(_pedido('v2')).containsKey('sinConexion'), isFalse);
  });

  group('conRecuerdo', () {
    test('recuerda la lista completa y, sin señal, busca en ella', () async {
      final recuerdo = _RecuerdoEnMemoria();
      var sinSenal = false;
      Future<Respuesta<List<ArticuloEnVenta>>> api(String texto) async =>
          sinSenal ? const Rechazo(Rechazo.sinConexion, 'Sin conexión') : buscarFijo(texto);
      final buscar = conRecuerdo(api, recuerdo, 'e1');
      await buscar('');
      expect(recuerdo.guardados['e1'], [gaseosa, arroz]);
      sinSenal = true;
      expect((await buscar('ARROZ') as Exito<List<ArticuloEnVenta>>).valor, [arroz]);
      expect(await conRecuerdo(api, recuerdo, 'otra')(''), isA<Rechazo<List<ArticuloEnVenta>>>());
    });

    test('B4: cada búsqueda con señal suma lo encontrado sin borrar lo que ya estaba', () async {
      final recuerdo = _RecuerdoEnMemoria();
      await conRecuerdo(buscarFijo, recuerdo, 'e1')('arroz');
      await conRecuerdo(buscarFijo, recuerdo, 'e1')('gas');
      expect(recuerdo.guardados['e1'], [gaseosa, arroz]);
    });

    test('B4: guarda hasta 500 productos, los más recientes primero, sin repetir', () {
      final muchos = [for (var i = 0; i < 600; i++) ArticuloEnVenta(id: 'p$i', nombre: 'Producto $i', precio: '1000')];
      final juntos = juntarRecordados(muchos.sublist(0, 50), muchos);
      expect(juntos, hasLength(maximoDeArticulosRecordados));
      expect(juntos.map((a) => a.id).toSet(), hasLength(maximoDeArticulosRecordados));
      expect(juntos.first.id, 'p0');
    });

    test('otro rechazo se muestra tal cual', () async {
      final recuerdo = _RecuerdoEnMemoria();
      final rechazo = await conRecuerdo((_) async => const Rechazo('permiso.denegado', 'No tienes permiso'), recuerdo, 'e1')('');
      expect((rechazo as Rechazo).codigo, 'permiso.denegado');
      expect(recuerdo.guardados, isEmpty);
    });
  });
}

class _RecuerdoEnMemoria implements RecuerdoDeArticulos {
  final guardados = <String, List<ArticuloEnVenta>>{};

  @override
  Future<List<ArticuloEnVenta>> leer(String empresaId) async => guardados[empresaId] ?? const [];

  @override
  Future<void> guardar(String empresaId, List<ArticuloEnVenta> articulos) async => guardados[empresaId] = articulos;
}
