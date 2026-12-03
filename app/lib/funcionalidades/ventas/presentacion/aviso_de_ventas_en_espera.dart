import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import 'sincronizador_de_ventas.dart';

/// HU-06.05: cuántas ventas de este negocio esperan señal en el celular, y las que la API no recibió con su motivo.
/// Ícono y palabra, nunca solo color. No aparece si no hay nada esperando.
class AvisoDeVentasEnEspera extends StatelessWidget {
  const AvisoDeVentasEnEspera({super.key, required this.sincronizador, required this.empresaId});

  final SincronizadorDeVentas sincronizador;
  final String empresaId;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: sincronizador,
    builder: (context, _) {
      final paleta = context.paleta;
      final pendientes = sincronizador.pendientesDe(empresaId);
      if (sincronizador.ilegible) {
        return _Franja(
          icono: Icons.report_outlined,
          color: paleta.error,
          fondo: paleta.errorFondo,
          texto: 'No pudimos leer las ventas guardadas sin internet en este celular. Escríbenos antes de borrar la app.',
        );
      }
      if (pendientes.isEmpty) return const SizedBox.shrink();
      final conProblema = pendientes.where((v) => v.problema != null).toList();
      final esperando = pendientes.length - conProblema.length;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (esperando > 0)
            _Franja(
              icono: Icons.cloud_off_outlined,
              color: paleta.pendiente,
              fondo: paleta.pendienteFondo,
              texto: esperando == 1
                  ? '1 venta guardada sin internet. Su factura sale sola cuando vuelva la señal.'
                  : '$esperando ventas guardadas sin internet. Sus facturas salen solas cuando vuelva la señal.',
            ),
          for (final venta in conProblema) ...[
            const SizedBox(height: EspacioConta.s2),
            _Franja(
              icono: Icons.report_outlined,
              color: paleta.error,
              fondo: paleta.errorFondo,
              texto: '${venta.provisional}: ${venta.problema}',
            ),
          ],
          if (conProblema.isNotEmpty)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () => sincronizador.enviar(reintentar: empresaId),
                child: const Text('Reintentar'),
              ),
            ),
          const SizedBox(height: EspacioConta.s4),
        ],
      );
    },
  );
}

class _Franja extends StatelessWidget {
  const _Franja({required this.icono, required this.color, required this.fondo, required this.texto});

  final IconData icono;
  final Color color;
  final Color fondo;
  final String texto;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      padding: const EdgeInsets.all(EspacioConta.s3),
      decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(RadioConta.campo)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icono, color: color),
          const SizedBox(width: EspacioConta.s2),
          Expanded(child: Text(texto, style: TextStyle(color: context.paleta.texto, fontSize: TextoConta.pequeno))),
        ],
      ),
    ),
  );
}
