import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/ventas.dart';
import 'hora_corta.dart';

/// La serie de una persona en un celular: cuántos recibos llegaron, cuáles faltan y cuáles llegaron fuera de orden.
/// Un faltante es una venta que sigue en el celular sin señal o que se borró del teléfono; uno fuera de orden, una
/// venta que estuvo atascada o puesta para tapar un salto. El dueño lo ve aquí.
class TarjetaDeSerie extends StatelessWidget {
  const TarjetaDeSerie({super.key, required this.serie});

  final SerieDeUnCelular serie;

  static String _lista(List<int> mostrados, int total) {
    final resto = total - mostrados.length;
    return resto > 0 ? '${mostrados.join(', ')} y $resto más' : mostrados.join(', ');
  }

  List<String> get _novedades => [
    if (serie.enOrden) 'Sin saltos',
    if (serie.totalQueFalta > 0) 'Faltan por llegar: ${_lista(serie.faltan, serie.totalQueFalta)}',
    if (serie.fueraDeOrden.isNotEmpty) 'Llegaron fuera de orden: ${serie.fueraDeOrden.join(', ')}',
  ];

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    leading: Icon(
      serie.enOrden ? Icons.check_circle_outline : Icons.warning_amber_outlined,
      color: serie.enOrden ? context.paleta.exito : context.paleta.advertencia,
    ),
    title: Text('Celular ${serie.dispositivo}: ${serie.recibidas} recibidas'),
    subtitle: Text(
      [serie.persona, ..._novedades, 'Última llegada ${horaCorta(serie.ultimaLlegada)}'].join('\n'),
      style: TextStyle(color: context.paleta.textoSuave),
    ),
    isThreeLine: true,
  );
}
