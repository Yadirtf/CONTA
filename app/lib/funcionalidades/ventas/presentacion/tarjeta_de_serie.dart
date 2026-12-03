import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/ventas.dart';
import 'hora_corta.dart';

/// La serie de un celular: cuántos recibos llegaron y cuáles faltan. Un faltante es una venta que sigue en el
/// celular sin señal o que se borró del teléfono: el dueño lo ve aquí.
class TarjetaDeSerie extends StatelessWidget {
  const TarjetaDeSerie({super.key, required this.serie});

  final SerieDeUnCelular serie;

  String get _faltan {
    final numeros = serie.faltan.join(', ');
    final resto = serie.totalQueFalta - serie.faltan.length;
    return resto > 0 ? 'Faltan por llegar: $numeros y $resto más' : 'Faltan por llegar: $numeros';
  }

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    leading: Icon(
      serie.completa ? Icons.check_circle_outline : Icons.warning_amber_outlined,
      color: serie.completa ? context.paleta.exito : context.paleta.advertencia,
    ),
    title: Text('Celular ${serie.dispositivo}: ${serie.recibidas} recibidas'),
    subtitle: Text(
      '${serie.completa ? 'Sin saltos' : _faltan}\nÚltima llegada ${horaCorta(serie.ultimaLlegada)}',
      style: TextStyle(color: context.paleta.textoSuave),
    ),
    isThreeLine: true,
  );
}
