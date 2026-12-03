import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/ventas.dart';
import 'hora_corta.dart';

/// Un recibo provisional con su factura: «P-A1B2C3D4-0007 → SETP990000123», cuándo se cobró y cuándo llegó.
class FilaDeRecibo extends StatelessWidget {
  const FilaDeRecibo({super.key, required this.venta});

  final VentaLlegadaSinConexion venta;

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    title: Text('${venta.provisional} → ${venta.numero}'),
    subtitle: Text(
      '${pesos(venta.total)} · cobrada ${horaCorta(venta.vendidaEn)} · llegó ${horaCorta(venta.recibidaEn)}',
      style: TextStyle(color: context.paleta.textoSuave),
    ),
  );
}
