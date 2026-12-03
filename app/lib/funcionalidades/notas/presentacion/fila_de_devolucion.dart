import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/notas.dart';

/// Un producto de la factura con «−» y «+» para decir cuántas unidades devolvieron.
class FilaDeDevolucion extends StatelessWidget {
  const FilaDeDevolucion({super.key, required this.linea, required this.unidades, required this.alCambiar});

  final LineaCorregible linea;
  final int unidades;
  final void Function(int delta) alCambiar;

  @override
  Widget build(BuildContext context) {
    final maximo = linea.unidadesEnteras;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(linea.descripcion),
      subtitle: Text(
        maximo == 0 ? 'Se vendió por peso o medida: anula la venta para corregirla' : 'Vendidas: $maximo · ${pesos(linea.total)}',
        style: TextStyle(color: context.paleta.textoSuave),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          IconButton(
            tooltip: 'Una menos de ${linea.descripcion}',
            onPressed: unidades > 0 ? () => alCambiar(-1) : null,
            icon: const Icon(Icons.remove),
          ),
          Text('$unidades', style: const TextStyle(fontSize: TextoConta.subtitulo)),
          IconButton(
            tooltip: 'Una más de ${linea.descripcion}',
            onPressed: unidades < maximo ? () => alCambiar(1) : null,
            icon: const Icon(Icons.add),
          ),
        ],
      ),
    );
  }
}
