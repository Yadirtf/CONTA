// HU-06.07: el aviso que ve el dueño, con palabras de la calle en modo simple y técnicas en modo contador. Dart puro.

import 'numeracion.dart';

/// Un aviso para la pantalla de inicio. [urgente]: hoy no se puede facturar con esa clase.
final class AvisoDeNumeracion {
  const AvisoDeNumeracion(this.texto, {required this.urgente});
  final String texto;
  final bool urgente;
}

const _meses = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/// «2027-01-04» → «4 de enero de 2027». Si no es una fecha, la deja como llegó.
String fechaLarga(String iso) {
  final partes = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(iso);
  final mes = int.tryParse(partes?.group(2) ?? '') ?? 0;
  if (partes == null || mes < 1 || mes > 12) return iso;
  return '${int.parse(partes.group(3)!)} de ${_meses[mes - 1]} de ${partes.group(1)}';
}

/// 4999989 → «4.999.989».
String miles(int numero) {
  final texto = '$numero';
  final grupos = <String>[];
  for (var fin = texto.length; fin > 0; fin -= 3) {
    grupos.insert(0, texto.substring(fin < 3 ? 0 : fin - 3, fin));
  }
  return grupos.join('.');
}

/// El aviso de una clase, o null si no hay nada que hacer (al día, o ya cargó la siguiente resolución).
AvisoDeNumeracion? avisoDeNumeracion(EstadoDeNumeracion e, {required bool modoContador}) {
  if (!e.atender) return null;
  return modoContador ? _tecnico(e) : _simple(e);
}

AvisoDeNumeracion _simple(EstadoDeNumeracion e) {
  final cosa = e.clase == ClaseDeNumeracion.factura ? 'factura' : 'tiquete POS';
  final cosas = e.clase == ClaseDeNumeracion.factura ? 'facturas' : 'tiquetes POS';
  const pide = 'Pide a la DIAN una resolución nueva y cárgala en «Facturación electrónica».';
  if (e.niveles.contains(NivelDeNumeracion.vencida)) {
    return AvisoDeNumeracion('Tus números de $cosa vencieron el ${fechaLarga(e.vigenteHasta)}: no puedes hacer $cosas. $pide', urgente: true);
  }
  if (e.niveles.contains(NivelDeNumeracion.agotada)) {
    return AvisoDeNumeracion('Se acabaron tus números de $cosa: no puedes hacer $cosas. $pide', urgente: true);
  }
  if (!e.enUso) {
    return AvisoDeNumeracion('Tus números de $cosa empiezan el ${fechaLarga(e.vigenteDesde)}. Hasta ese día no puedes hacer $cosas.', urgente: true);
  }
  final partes = [
    if (e.niveles.contains(NivelDeNumeracion.porAgotarse))
      e.disponibles == 1 ? 'Te queda 1 número de $cosa.' : 'Te quedan ${miles(e.disponibles)} números de $cosa.',
    if (e.niveles.contains(NivelDeNumeracion.porVencer)) 'Tus números de $cosa vencen el ${fechaLarga(e.vigenteHasta)}.',
  ];
  return AvisoDeNumeracion('${partes.join(' ')} $pide', urgente: false);
}

AvisoDeNumeracion _tecnico(EstadoDeNumeracion e) {
  final clase = e.clase == ClaseDeNumeracion.factura ? 'factura electrónica' : 'documento equivalente POS';
  final rango = 'Resolución ${e.numero} de $clase (prefijo ${e.prefijo.isEmpty ? 'sin prefijo' : e.prefijo})';
  const solicite = 'Solicite una nueva resolución de numeración en el portal de la DIAN y regístrela.';
  if (e.niveles.contains(NivelDeNumeracion.vencida)) {
    return AvisoDeNumeracion('$rango: vigencia vencida el ${e.vigenteHasta}. $solicite', urgente: true);
  }
  if (e.niveles.contains(NivelDeNumeracion.agotada)) {
    return AvisoDeNumeracion('$rango: rango agotado (${miles(e.total)} de ${miles(e.total)} usados). $solicite', urgente: true);
  }
  if (!e.enUso) {
    return AvisoDeNumeracion('$rango: vigente desde ${e.vigenteDesde}; hoy no hay rango vigente.', urgente: true);
  }
  final partes = [
    if (e.niveles.contains(NivelDeNumeracion.porAgotarse)) 'quedan ${miles(e.disponibles)} de ${miles(e.total)} números',
    if (e.niveles.contains(NivelDeNumeracion.porVencer)) 'vigente hasta ${e.vigenteHasta}',
  ];
  return AvisoDeNumeracion('$rango: ${partes.join(', ')}. $solicite', urgente: false);
}
