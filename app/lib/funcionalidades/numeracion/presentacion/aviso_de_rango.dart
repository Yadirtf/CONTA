import 'package:material_ui/material_ui.dart';

import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/aviso_de_numeracion.dart';
import '../dominio/numeracion.dart';

/// HU-06.07: en el inicio del negocio, el aviso de que los números de factura o de tiquete POS se acaban o vencen.
/// Lo pide una vez al abrir; sin señal o sin nada que hacer no muestra nada. Ícono y palabra, nunca solo color.
class AvisoDeRango extends StatefulWidget {
  const AvisoDeRango({
    super.key,
    required this.repositorio,
    required this.empresaId,
    required this.modoContador,
    this.alCargarResolucion,
  });

  final RepositorioDeNumeracion repositorio;
  final String empresaId;
  final bool modoContador;

  /// Abre la configuración DIAN para cargar la resolución nueva. Solo llega al dueño.
  final VoidCallback? alCargarResolucion;

  @override
  State<AvisoDeRango> createState() => _AvisoDeRangoState();
}

class _AvisoDeRangoState extends State<AvisoDeRango> {
  late final _estado = widget.repositorio.consultar(widget.empresaId);

  @override
  Widget build(BuildContext context) => FutureBuilder<Respuesta<List<EstadoDeNumeracion>>>(
    future: _estado,
    builder: (context, foto) {
      final avisos = switch (foto.data) {
        Exito(:final valor) => [
          for (final estado in valor) ?avisoDeNumeracion(estado, modoContador: widget.modoContador),
        ],
        _ => const <AvisoDeNumeracion>[],
      };
      if (avisos.isEmpty) return const SizedBox.shrink();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final aviso in avisos) ...[_Franja(aviso), const SizedBox(height: EspacioConta.s2)],
          if (widget.alCargarResolucion case final cargar?)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(onPressed: cargar, child: const Text('Cargar resolución')),
            ),
          const SizedBox(height: EspacioConta.s2),
        ],
      );
    },
  );
}

class _Franja extends StatelessWidget {
  const _Franja(this.aviso);

  final AvisoDeNumeracion aviso;

  @override
  Widget build(BuildContext context) {
    final paleta = context.paleta;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(EspacioConta.s3),
        decoration: BoxDecoration(
          color: aviso.urgente ? paleta.errorFondo : paleta.advertenciaFondo,
          borderRadius: BorderRadius.circular(RadioConta.campo),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(aviso.urgente ? Icons.report_outlined : Icons.warning_amber_outlined, color: aviso.urgente ? paleta.error : paleta.advertencia),
            const SizedBox(width: EspacioConta.s2),
            Expanded(child: Text(aviso.texto, style: TextStyle(color: paleta.texto, fontSize: TextoConta.pequeno))),
          ],
        ),
      ),
    );
  }
}
