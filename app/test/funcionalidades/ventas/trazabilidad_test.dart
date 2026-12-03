import 'dart:convert';

import 'package:conta_app/funcionalidades/ventas/datos/trazabilidad_sin_conexion_http.dart';
import 'package:conta_app/funcionalidades/ventas/dominio/ventas.dart';
import 'package:conta_app/funcionalidades/ventas/presentacion/pantalla_ventas_sin_internet.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' show UniqueKey;
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'pantallas_de_venta_test.dart' show conTema;

const _respuesta = {
  'celulares': [
    {
      'dispositivo': 'A1B2C3D4',
      'persona': '+57 300 *** 4567',
      'recibidas': 12,
      'ultima': 14,
      'faltan': [5, 7],
      'totalQueFalta': 2,
      'fueraDeOrden': [3],
      'ultimaLlegada': '2026-12-03T20:00:00.000Z',
    },
    {
      'dispositivo': '0F0F0F0F',
      'persona': '+57 310 *** 0001',
      'recibidas': 3,
      'ultima': 3,
      'faltan': <int>[],
      'totalQueFalta': 0,
      'fueraDeOrden': <int>[],
      'ultimaLlegada': '2026-12-03T19:00:00.000Z',
    },
  ],
  'ventas': [
    {
      'ventaId': 'v1',
      'provisional': 'P-A1B2C3D4-0014',
      'persona': '+57 300 *** 4567',
      'numero': 'SETP990000123',
      'total': '7500.00',
      'vendidaEn': '2026-12-03T15:04:05.000Z',
      'recibidaEn': '2026-12-03T20:00:00.000Z',
    },
    {
      'ventaId': 'v2',
      'provisional': 'P-0F0F0F0F-0003',
      'persona': '+57 310 *** 0001',
      'numero': 'SETP990000124',
      'total': '1000.00',
      'vendidaEn': null,
      'recibidaEn': '2026-12-03T19:00:00.000Z',
    },
  ],
};

class _TrazabilidadFalsa implements RepositorioDeTrazabilidadSinConexion {
  _TrazabilidadFalsa(this.respuesta);

  final Respuesta<TrazabilidadSinConexion> respuesta;
  final pedidas = <String>[];

  @override
  Future<Respuesta<TrazabilidadSinConexion>> consultar(String empresaId) async {
    pedidas.add(empresaId);
    return respuesta;
  }
}

void main() {
  test('pide GET /ventas-sin-conexion con X-Empresa y lee la serie y los recibos', () async {
    late http.Request enviado;
    final repositorio = TrazabilidadSinConexionHttp(
      'https://api.ejemplo',
      token: () => 't',
      cliente: MockClient((pedido) async {
        enviado = pedido;
        return http.Response(jsonEncode(_respuesta), 200, headers: {'content-type': 'application/json'});
      }),
    );
    final t = ((await repositorio.consultar('e1')) as Exito<TrazabilidadSinConexion>).valor;
    expect(enviado.method, 'GET');
    expect(enviado.url.path, '/ventas-sin-conexion');
    expect(enviado.headers['X-Empresa'], 'e1');
    expect(t.celulares.first.faltan, [5, 7]);
    expect(t.celulares.first.fueraDeOrden, [3]);
    expect(t.celulares.first.enOrden, isFalse);
    expect(t.celulares.last.enOrden, isTrue);
    expect(t.ventas.first.provisional, 'P-A1B2C3D4-0014');
    expect(t.ventas.first.vendidaEn, DateTime.utc(2026, 12, 3, 15, 4, 5));
    expect(t.ventas.last.vendidaEn, isNull);
  });

  test('una respuesta sin un campo es un error de formato, nunca una serie inventada', () async {
    final repositorio = TrazabilidadSinConexionHttp(
      'https://api.ejemplo',
      token: () => 't',
      cliente: MockClient(
        (_) async => http.Response(jsonEncode({'celulares': [{'dispositivo': 'A1B2C3D4'}], 'ventas': []}), 200),
      ),
    );
    expect(await repositorio.consultar('e1'), isA<Rechazo<TrazabilidadSinConexion>>());
  });

  test('un cajero recibe el rechazo de la API', () async {
    final repositorio = TrazabilidadSinConexionHttp(
      'https://api.ejemplo',
      token: () => 't',
      cliente: MockClient(
        (_) async => http.Response(jsonEncode({'codigo': 'acceso.sin-permiso', 'mensaje': 'No tienes permiso.'}), 403),
      ),
    );
    expect(((await repositorio.consultar('e1')) as Rechazo).codigo, 'acceso.sin-permiso');
  });

  testWidgets('«Ventas sin internet» muestra los recibos que faltan y cada recibo con su factura', (tester) async {
    final t = await TrazabilidadSinConexionHttp(
      'https://api.ejemplo',
      token: () => 't',
      cliente: MockClient((_) async => http.Response(jsonEncode(_respuesta), 200)),
    ).consultar('e1');
    final repositorio = _TrazabilidadFalsa(t);
    await tester.pumpWidget(conTema(PantallaVentasSinInternet(repositorio: repositorio, empresaId: 'e1')));
    await tester.pumpAndSettle();
    expect(repositorio.pedidas, ['e1']);
    expect(find.text('Celular A1B2C3D4: 12 recibidas'), findsOneWidget);
    expect(find.textContaining('Faltan por llegar: 5, 7'), findsOneWidget);
    expect(find.textContaining('Llegaron fuera de orden: 3'), findsOneWidget);
    expect(find.textContaining('+57 300 *** 4567'), findsNWidgets(2));
    expect(find.textContaining('Sin saltos'), findsOneWidget);
    expect(find.text('P-A1B2C3D4-0014 → SETP990000123'), findsOneWidget);
    expect(find.textContaining('hora del celular dudosa'), findsOneWidget);
  });

  testWidgets('si faltan más de los que manda la API, dice cuántos más', (tester) async {
    final repositorio = _TrazabilidadFalsa(
      Exito(
        TrazabilidadSinConexion(
          celulares: [
            SerieDeUnCelular(
              dispositivo: 'A1B2C3D4',
              persona: '+57 300 *** 4567',
              recibidas: 1,
              ultima: 60,
              faltan: [for (var i = 1; i <= 50; i++) i],
              totalQueFalta: 59,
              ultimaLlegada: DateTime.utc(2026, 12, 3),
            ),
          ],
          ventas: const [],
        ),
      ),
    );
    await tester.pumpWidget(conTema(PantallaVentasSinInternet(repositorio: repositorio, empresaId: 'e1')));
    await tester.pumpAndSettle();
    expect(find.textContaining('y 9 más'), findsOneWidget);
  });

  testWidgets('sin ventas sin internet lo dice, y si no carga muestra el aviso', (tester) async {
    await tester.pumpWidget(
      conTema(
        PantallaVentasSinInternet(
          repositorio: _TrazabilidadFalsa(const Exito(TrazabilidadSinConexion(celulares: [], ventas: []))),
          empresaId: 'e1',
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Todavía no llegan ventas hechas sin internet.'), findsOneWidget);

    await tester.pumpWidget(
      conTema(
        PantallaVentasSinInternet(
          key: UniqueKey(),
          repositorio: _TrazabilidadFalsa(const Rechazo('acceso.sin-permiso', 'No tienes permiso.')),
          empresaId: 'e1',
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('No tienes permiso.'), findsOneWidget);
  });
}
