import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/ventas.dart';

/// HU-06.05: la venta quedó guardada en el celular sin señal. Muestra el recibo provisional para el cliente y dice,
/// con palabras de la calle, que la factura sale sola cuando vuelva el internet.
class PantallaGuardadaSinSenal extends StatelessWidget {
  const PantallaGuardadaSinSenal({super.key, required this.venta});

  final VentaEnEspera venta;

  @override
  Widget build(BuildContext context) {
    final paleta = context.paleta;
    final pedido = venta.pedido;
    return Scaffold(
      appBar: AppBar(title: const Text('Guardada sin internet'), automaticallyImplyLeading: false),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(EspacioConta.s4),
          children: [
            Text(
              'Recibo ${venta.provisional}',
              style: const TextStyle(fontSize: TextoConta.titulo, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: EspacioConta.s2),
            Text(
              pesos(pedido.carrito.total),
              style: const TextStyle(fontSize: TextoConta.total, fontWeight: FontWeight.w700),
            ),
            Text(
              '${pedido.medioDePago.nombre} · ${pedido.comprador?.nombre ?? 'Consumidor final'}',
              style: TextStyle(color: paleta.textoSuave),
            ),
            const SizedBox(height: EspacioConta.s6),
            Semantics(
              liveRegion: true,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.cloud_off_outlined, color: paleta.pendiente),
                  const SizedBox(width: EspacioConta.s2),
                  const Expanded(
                    child: Text(
                      'No hay internet. La venta quedó guardada en este celular y su factura sale sola cuando vuelva '
                      'la señal. Dale al cliente este número de recibo.',
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: EspacioConta.s8),
            SizedBox(
              height: AlturaConta.botonPrincipal,
              child: FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Nueva venta')),
            ),
          ],
        ),
      ),
    );
  }
}
