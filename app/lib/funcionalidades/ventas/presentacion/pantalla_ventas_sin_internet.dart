import 'package:material_ui/material_ui.dart';

import '../../../nucleo/componentes/franja_de_aviso.dart';
import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/ventas.dart';
import 'controlador_de_trazabilidad.dart';
import 'fila_de_recibo.dart';
import 'tarjeta_de_serie.dart';

/// «Ventas sin internet» (HU-06.05, ADR-0020), para el dueño y el contador: cada celular con su serie de recibos
/// provisionales y los saltos, y cada recibo con la factura que le salió. Se recarga deslizando hacia abajo.
class PantallaVentasSinInternet extends StatefulWidget {
  const PantallaVentasSinInternet({super.key, required this.repositorio, required this.empresaId});

  final RepositorioDeTrazabilidadSinConexion repositorio;
  final String empresaId;

  @override
  State<PantallaVentasSinInternet> createState() => _PantallaVentasSinInternetState();
}

class _PantallaVentasSinInternetState extends State<PantallaVentasSinInternet> {
  late final _datos = ControladorDeTrazabilidad(widget.repositorio, widget.empresaId)..cargar();

  @override
  void dispose() {
    _datos.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Ventas sin internet')),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: _datos,
        builder: (context, _) {
          final d = _datos;
          final t = d.trazabilidad;
          final suave = TextStyle(color: context.paleta.textoSuave);
          return RefreshIndicator(
            onRefresh: d.cargar,
            child: ListView(
              padding: const EdgeInsets.all(EspacioConta.s4),
              children: [
                if (d.aviso != null) ...[FranjaDeAviso(d.aviso!), const SizedBox(height: EspacioConta.s4)],
                if (d.cargando && t == null) const Center(child: CircularProgressIndicator()),
                if (t != null && t.vacia) Text('Todavía no llegan ventas hechas sin internet.', style: suave),
                if (t != null && !t.vacia) ...[
                  Text(
                    'Cada persona numera sus recibos 1, 2, 3… en su celular. Si falta uno, esa venta sigue en el '
                    'celular sin señal o se borró del teléfono. Si uno llega fuera de orden, revísalo con quien cobró.',
                    style: suave,
                  ),
                  const SizedBox(height: EspacioConta.s4),
                  for (final serie in t.celulares) TarjetaDeSerie(serie: serie),
                  const Divider(),
                  Text('Recibos con su factura', style: Theme.of(context).textTheme.titleMedium),
                  for (final venta in t.ventas) FilaDeRecibo(venta: venta),
                ],
              ],
            ),
          );
        },
      ),
    ),
  );
}
