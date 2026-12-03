import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/ventas.dart';
import 'boton_compartir.dart';
import 'cola_de_comprobantes.dart';

/// Una venta en «Mis ventas»: número, comprador, total y en qué va. Se comparte si no fue rechazada: si aún va
/// para la DIAN, queda en cola y sale sola cuando la aprueben.
class FilaDeVenta extends StatelessWidget {
  const FilaDeVenta({super.key, required this.venta, required this.cola, required this.empresaId, this.alCorregir});

  final VentaReciente venta;
  final ColaDeComprobantes cola;
  final String empresaId;

  /// HU-06.03: abre «Corregir venta». Solo llega si la persona puede hacer notas; se ofrece en facturas aprobadas.
  final void Function(VentaReciente venta)? alCorregir;

  bool get _corregible =>
      alCorregir != null && venta.estado == EstadoDeLaVenta.aceptada && venta.documento == DocumentoDeLaVenta.factura;

  static String _estado(EstadoDeLaVenta e) => switch (e) {
    EstadoDeLaVenta.pendiente => 'Va para la DIAN',
    EstadoDeLaVenta.aceptada => 'Aprobada',
    EstadoDeLaVenta.rechazada => 'No aceptada',
  };

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: cola,
    builder: (context, _) {
      final mensaje = cola.estadoDe(venta.id)?.mensaje;
      return ListTile(
        contentPadding: EdgeInsets.zero,
        title: Text('${venta.numero} · ${pesos(venta.total)}'),
        subtitle: Text(
          [venta.documento.nombre, venta.comprador, _estado(venta.estado)].join(' · ') + (mensaje == null ? '' : '\n$mensaje'),
          style: TextStyle(color: context.paleta.textoSuave),
        ),
        isThreeLine: mensaje != null,
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_corregible)
              IconButton(
                tooltip: 'Corregir venta ${venta.numero}',
                onPressed: () => alCorregir!(venta),
                icon: const Icon(Icons.edit_note),
              ),
            if (venta.estado != EstadoDeLaVenta.rechazada)
              BotonCompartir(cola: cola, empresaId: empresaId, ventaId: venta.id, numero: venta.numero, completo: false),
          ],
        ),
      );
    },
  );
}
