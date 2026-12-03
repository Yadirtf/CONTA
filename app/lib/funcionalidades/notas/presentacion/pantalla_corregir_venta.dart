import 'package:material_ui/material_ui.dart';

import '../../../nucleo/componentes/boton_principal.dart';
import '../../../nucleo/componentes/franja_de_aviso.dart';
import '../../../nucleo/tema/tema_conta.dart';
import '../dominio/notas.dart';
import 'controlador_de_correccion.dart';
import 'fila_de_devolucion.dart';

/// «Corregir venta» (HU-06.03): una factura aprobada no se edita; se corrige con una nota crédito. En palabras
/// sencillas: anular toda la venta o decir qué productos devolvieron, y por qué.
class PantallaCorregirVenta extends StatefulWidget {
  const PantallaCorregirVenta({super.key, required this.repositorio, required this.empresaId, required this.ventaId});

  final RepositorioDeNotas repositorio;
  final String empresaId;
  final String ventaId;

  @override
  State<PantallaCorregirVenta> createState() => _PantallaCorregirVentaState();
}

class _PantallaCorregirVentaState extends State<PantallaCorregirVenta> {
  late final _c = ControladorDeCorreccion(widget.repositorio, widget.empresaId, widget.ventaId)..cargar();
  final _motivo = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    _motivo.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Corregir venta')),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: _c,
        builder: (context, _) => ListView(
          padding: const EdgeInsets.all(EspacioConta.s4),
          children: [
            if (_c.aviso != null) ...[FranjaDeAviso(_c.aviso!), const SizedBox(height: EspacioConta.s4)],
            if (_c.cargando) const Center(child: CircularProgressIndicator()),
            if (_c.nota case final nota?) ..._listo(nota) else if (_c.venta case final venta? when venta.aprobada) ..._formulario(venta),
          ],
        ),
      ),
    ),
  );

  List<Widget> _formulario(VentaParaCorregir venta) => [
    Text('Factura ${venta.numero}', style: const TextStyle(fontSize: TextoConta.subtitulo)),
    const SizedBox(height: EspacioConta.s2),
    Text(
      'La factura no se cambia: sale una nota crédito que la corrige ante la DIAN.',
      style: TextStyle(color: context.paleta.textoSuave),
    ),
    const SizedBox(height: EspacioConta.s4),
    SegmentedButton<QueSeCorrige>(
      segments: const [
        ButtonSegment(value: QueSeCorrige.productos, label: Text('Devolvieron productos')),
        ButtonSegment(value: QueSeCorrige.todo, label: Text('Anular toda la venta')),
      ],
      selected: {_c.que},
      onSelectionChanged: (elegido) => _c.elegir(elegido.single),
    ),
    const SizedBox(height: EspacioConta.s4),
    if (_c.que == QueSeCorrige.productos)
      for (final linea in venta.lineas)
        FilaDeDevolucion(linea: linea, unidades: _c.unidadesDe(linea), alCambiar: (delta) => _c.cambiar(linea, delta)),
    const SizedBox(height: EspacioConta.s3),
    TextField(
      controller: _motivo,
      maxLength: motivoMaximo,
      textInputAction: TextInputAction.done,
      decoration: const InputDecoration(labelText: '¿Por qué?', hintText: 'El cliente devolvió una gaseosa'),
    ),
    const SizedBox(height: EspacioConta.s4),
    BotonPrincipal(texto: 'Hacer nota crédito', ocupado: _c.enviando, alTocar: () => _c.enviar(_motivo.text)),
  ];

  List<Widget> _listo(NotaEmitida nota) => [
    Text('${nota.nombreDelDocumento} ${nota.numero}', style: const TextStyle(fontSize: TextoConta.subtitulo)),
    const SizedBox(height: EspacioConta.s2),
    Text('Por ${pesos(nota.total)}. ${nota.mensaje}'),
    const SizedBox(height: EspacioConta.s4),
    BotonPrincipal(texto: 'Volver', ocupado: false, alTocar: () => Navigator.of(context).pop()),
  ];
}
