import 'dart:convert';

import 'package:conta_app/funcionalidades/numeracion/datos/numeracion_http.dart';
import 'package:conta_app/funcionalidades/numeracion/dominio/numeracion.dart';
import 'package:conta_app/funcionalidades/numeracion/presentacion/aviso_de_rango.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart' show Scaffold, Text;
import 'package:http/testing.dart';

import '../ventas/pantallas_de_venta_test.dart' show conTema;

// HU-06.07: el aviso de rango en el inicio del negocio y la lectura de GET /numeracion.

Map<String, Object?> clase(String codigo, {List<String> niveles = const ['por-agotarse'], bool atender = true}) => {
  'clase': codigo,
  'resolucionId': 'r-$codigo',
  'prefijo': 'SETP',
  'numero': '18760000001',
  'disponibles': 38,
  'total': 5000,
  'vigenteDesde': '2026-01-01',
  'vigenteHasta': '2027-06-30',
  'enUso': true,
  'niveles': niveles,
  'conRelevo': false,
  'atender': atender,
};

class _NumeracionFalsa implements RepositorioDeNumeracion {
  _NumeracionFalsa(this.respuesta);
  final Respuesta<List<EstadoDeNumeracion>> respuesta;
  final pedidas = <String>[];

  @override
  Future<Respuesta<List<EstadoDeNumeracion>>> consultar(String empresaId) async {
    pedidas.add(empresaId);
    return respuesta;
  }
}

Future<Respuesta<List<EstadoDeNumeracion>>> leer(Object cuerpo, {int estado = 200}) => NumeracionHttp(
  'https://api.ejemplo',
  token: () => 't',
  cliente: MockClient((_) async => http.Response(jsonEncode(cuerpo), estado)),
).consultar('e1');

void main() {
  test('pide GET /numeracion con X-Empresa e ignora niveles o clases que esta app no conoce', () async {
    late http.Request enviado;
    final repositorio = NumeracionHttp(
      'https://api.ejemplo',
      token: () => 't',
      cliente: MockClient((pedido) async {
        enviado = pedido;
        return http.Response(
          jsonEncode({
            'clases': [clase('factura', niveles: ['por-agotarse', 'algo-nuevo']), clase('nomina')],
          }),
          200,
        );
      }),
    );
    final estados = ((await repositorio.consultar('e1')) as Exito<List<EstadoDeNumeracion>>).valor;
    expect(enviado.method, 'GET');
    expect(enviado.url.path, '/numeracion');
    expect(enviado.headers['X-Empresa'], 'e1');
    expect(estados, hasLength(1));
    expect(estados.single.niveles, {NivelDeNumeracion.porAgotarse});
  });

  test('un campo que falta es un error de formato', () async {
    expect(await leer({'clases': [{'clase': 'factura'}]}), isA<Rechazo<List<EstadoDeNumeracion>>>());
  });

  testWidgets('el dueño ve el aviso y el botón para cargar la resolución', (tester) async {
    final repositorio = _NumeracionFalsa(await leer({'clases': [clase('factura'), clase('pos', niveles: [], atender: false)]}));
    var abrio = false;
    await tester.pumpWidget(
      conTema(
        Scaffold(
          body: AvisoDeRango(repositorio: repositorio, empresaId: 'e1', modoContador: false, alCargarResolucion: () => abrio = true),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(repositorio.pedidas, ['e1']);
    expect(find.textContaining('Te quedan 38 números de factura.'), findsOneWidget);
    expect(find.textContaining('tiquete POS'), findsNothing);
    await tester.tap(find.text('Cargar resolución'));
    expect(abrio, isTrue);
  });

  testWidgets('el contador lo ve en términos técnicos y sin el botón del dueño', (tester) async {
    final repositorio = _NumeracionFalsa(await leer({'clases': [clase('factura')]}));
    await tester.pumpWidget(conTema(Scaffold(body: AvisoDeRango(repositorio: repositorio, empresaId: 'e1', modoContador: true))));
    await tester.pumpAndSettle();
    expect(find.textContaining('quedan 38 de 5.000 números'), findsOneWidget);
    expect(find.text('Cargar resolución'), findsNothing);
  });

  testWidgets('sin señal, sin permiso o al día no muestra nada', (tester) async {
    for (final respuesta in <Respuesta<List<EstadoDeNumeracion>>>[
      const Rechazo(Rechazo.sinConexion, 'Sin señal'),
      const Rechazo('permiso.denegado', 'No tienes permiso'),
      await leer({'clases': [clase('factura', niveles: [], atender: false)]}),
    ]) {
      await tester.pumpWidget(conTema(Scaffold(body: AvisoDeRango(repositorio: _NumeracionFalsa(respuesta), empresaId: 'e1', modoContador: false))));
      await tester.pumpAndSettle();
      expect(find.byType(Text), findsNothing);
    }
  });
}
