import 'package:conta_app/funcionalidades/numeracion/dominio/aviso_de_numeracion.dart';
import 'package:conta_app/funcionalidades/numeracion/dominio/numeracion.dart';
import 'package:flutter_test/flutter_test.dart';

// HU-06.07: el texto del aviso, en palabras de la calle o técnicas según el modo.

EstadoDeNumeracion estado({
  ClaseDeNumeracion clase = ClaseDeNumeracion.factura,
  int disponibles = 38,
  bool enUso = true,
  Set<NivelDeNumeracion> niveles = const {NivelDeNumeracion.porAgotarse},
  bool atender = true,
}) => EstadoDeNumeracion(
  clase: clase,
  prefijo: 'SETP',
  numero: '18760000001',
  disponibles: disponibles,
  total: 5000,
  vigenteDesde: '2026-01-01',
  vigenteHasta: '2027-01-04',
  enUso: enUso,
  niveles: niveles,
  conRelevo: false,
  atender: atender,
);

void main() {
  test('al día o con la siguiente resolución ya cargada no hay aviso', () {
    expect(avisoDeNumeracion(estado(niveles: {}, atender: false), modoContador: false), isNull);
  });

  test('en modo simple dice cuántas quedan y qué hacer, sin palabras técnicas', () {
    final aviso = avisoDeNumeracion(estado(disponibles: 1038), modoContador: false)!;
    expect(aviso.texto, 'Te quedan 1.038 números de factura. Pide a la DIAN una resolución nueva y cárgala en «Facturación electrónica».');
    expect(aviso.urgente, isFalse);
    expect(avisoDeNumeracion(estado(disponibles: 1), modoContador: false)!.texto, startsWith('Te queda 1 número de factura.'));
  });

  test('junta «se acaba» y «vence» con la fecha en palabras', () {
    final aviso = avisoDeNumeracion(
      estado(niveles: {NivelDeNumeracion.porAgotarse, NivelDeNumeracion.porVencer}),
      modoContador: false,
    )!;
    expect(aviso.texto, contains('Te quedan 38 números de factura. Tus números de factura vencen el 4 de enero de 2027.'));
  });

  test('agotada, vencida o que todavía no empieza: urgente, no se puede facturar', () {
    final agotada = avisoDeNumeracion(estado(enUso: false, disponibles: 0, niveles: {NivelDeNumeracion.agotada}), modoContador: false)!;
    expect(agotada.urgente, isTrue);
    expect(agotada.texto, startsWith('Se acabaron tus números de factura: no puedes hacer facturas.'));
    final vencida = avisoDeNumeracion(
      estado(clase: ClaseDeNumeracion.pos, enUso: false, niveles: {NivelDeNumeracion.vencida, NivelDeNumeracion.agotada}),
      modoContador: false,
    )!;
    expect(vencida.texto, startsWith('Tus números de tiquete POS vencieron el 4 de enero de 2027'));
    final futura = avisoDeNumeracion(estado(enUso: false, niveles: {}), modoContador: false)!;
    expect(futura.texto, 'Tus números de factura empiezan el 1 de enero de 2026. Hasta ese día no puedes hacer facturas.');
  });

  test('en modo contador habla de resolución, prefijo y rango', () {
    final aviso = avisoDeNumeracion(estado(), modoContador: true)!;
    expect(aviso.texto, startsWith('Resolución 18760000001 de factura electrónica (prefijo SETP): quedan 38 de 5.000 números.'));
    final agotada = avisoDeNumeracion(estado(enUso: false, disponibles: 0, niveles: {NivelDeNumeracion.agotada}), modoContador: true)!;
    expect(agotada.texto, contains('rango agotado'));
  });

  test('fechaLarga y miles', () {
    expect(fechaLarga('2027-12-31'), '31 de diciembre de 2027');
    expect(fechaLarga('no es fecha'), 'no es fecha');
    expect(miles(5000001), '5.000.001');
    expect(miles(7), '7');
  });
}
