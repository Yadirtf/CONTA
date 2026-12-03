import 'package:conta_app/app.dart';
import 'package:conta_app/funcionalidades/acceso/dominio/acceso.dart';
import 'package:conta_app/funcionalidades/acceso/presentacion/controlador_de_acceso.dart';
import 'package:conta_app/funcionalidades/empresas/datos/repositorio_de_empresas_con_recuerdo.dart';
import 'package:conta_app/funcionalidades/empresas/dominio/empresas.dart';
import 'package:conta_app/funcionalidades/salud/dominio/estado_api.dart';
import 'package:conta_app/funcionalidades/ventas/dominio/ventas.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' show Widget;

import 'funcionalidades/acceso/dobles.dart';
import 'funcionalidades/clientes/dobles.dart';
import 'funcionalidades/configuracion_dian/dobles.dart';
import 'funcionalidades/empresas/dobles.dart';
import 'funcionalidades/miembros/dobles.dart';
import 'funcionalidades/notas/dobles.dart';
import 'funcionalidades/productos/dobles.dart';
import 'funcionalidades/ventas/dobles.dart';
import 'funcionalidades/verificacion/dobles.dart';

class _RepositorioFijo implements RepositorioSalud {
  @override
  Future<EstadoApi> consultar() async => const ApiViva('0.1.0');
}

class _TrazabilidadVacia implements RepositorioDeTrazabilidadSinConexion {
  @override
  Future<Respuesta<TrazabilidadSinConexion>> consultar(String empresaId) async =>
      const Exito(TrazabilidadSinConexion(celulares: [], ventas: []));
}

/// HU-06.05: la app con sesión, dentro de un negocio con el rol dado.
Widget _adentroComo(Rol rol, {RepositorioDeEmpresas? empresas}) {
  final almacen = AlmacenEnMemoria()
    ..sesion = SesionGuardada(token: 'x', venceEn: DateTime.now().add(const Duration(days: 1)), celular: '+573001234567');
  return ContaApp(
    acceso: ControladorDeAcceso(RepositorioDeAccesoFalso(), almacen),
    empresas: empresas ?? RepositorioDeEmpresasFalso([Empresa(id: 'e1', razonSocial: 'Tienda', membresia: membresiaDe(rol))]),
    miembros: RepositorioDeMiembrosFalso(),
    clientes: RepositorioDeClientesFalso(),
    productos: RepositorioDeProductosFalso(),
    ventas: RepositorioDeVentasFalso(),
    notas: RepositorioDeNotasFalso(),
    comprobantes: colaDePrueba(RepositorioDeVentasFalso(), CompartidorFalso()),
    trazabilidad: _TrazabilidadVacia(),
    verificacion: RepositorioDeVerificacionFalso(),
    configuracionDian: RepositorioDeConfiguracionDianFalso(),
    repositorioSalud: _RepositorioFijo(),
  );
}

void main() {
  testWidgets('HU-06.05: abierta sin señal, entra con el negocio recordado y deja vender', (tester) async {
    final api = RepositorioDeEmpresasFalso()..sinSenal = true;
    final recuerdo = RecuerdoDeEmpresasEnMemoria()
      ..porCelular['+573001234567'] = [Empresa(id: 'e1', razonSocial: 'Tienda', membresia: membresiaDe(Rol.cajero))];
    await tester.pumpWidget(
      _adentroComo(Rol.cajero, empresas: RepositorioDeEmpresasConRecuerdo(api, recuerdo, celular: () => '+573001234567')),
    );
    await tester.pumpAndSettle();
    expect(find.text('Tienda'), findsOneWidget);
    expect(find.text('Vender'), findsOneWidget);
  });

  testWidgets('HU-06.05: el cajero no ve «Ventas sin internet»', (tester) async {
    await tester.pumpWidget(_adentroComo(Rol.cajero));
    await tester.pumpAndSettle();
    expect(find.text('Mis ventas'), findsOneWidget);
    expect(find.text('Ventas sin internet'), findsNothing);
  });

  testWidgets('HU-06.05: el dueño abre «Ventas sin internet»', (tester) async {
    await tester.pumpWidget(_adentroComo(Rol.dueno));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ventas sin internet'));
    await tester.pumpAndSettle();
    expect(find.text('Todavía no llegan ventas hechas sin internet.'), findsOneWidget);
  });

  testWidgets('sin sesión la app pide el celular', (tester) async {
    final acceso = ControladorDeAcceso(RepositorioDeAccesoFalso(), AlmacenEnMemoria());
    await tester.pumpWidget(
      ContaApp(
        acceso: acceso,
        empresas: RepositorioDeEmpresasFalso([panaderia]),
        miembros: RepositorioDeMiembrosFalso(),
        clientes: RepositorioDeClientesFalso(),
        productos: RepositorioDeProductosFalso(),
        ventas: RepositorioDeVentasFalso(),
        notas: RepositorioDeNotasFalso(),
        comprobantes: colaDePrueba(RepositorioDeVentasFalso(), CompartidorFalso()),
        verificacion: RepositorioDeVerificacionFalso(),
        configuracionDian: RepositorioDeConfiguracionDianFalso(),
        repositorioSalud: _RepositorioFijo(),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Entra con tu celular'), findsOneWidget);
  });

  testWidgets('con sesión y una sola empresa entra a ella y muestra el estado del servidor', (tester) async {
    final almacen = AlmacenEnMemoria()
      ..sesion = SesionGuardada(
        token: 'x',
        venceEn: DateTime.now().add(const Duration(days: 1)),
        celular: '+573001234567',
      );
    final acceso = ControladorDeAcceso(RepositorioDeAccesoFalso(), almacen);
    await tester.pumpWidget(
      ContaApp(
        acceso: acceso,
        empresas: RepositorioDeEmpresasFalso([panaderia]),
        miembros: RepositorioDeMiembrosFalso(),
        clientes: RepositorioDeClientesFalso(),
        productos: RepositorioDeProductosFalso(),
        ventas: RepositorioDeVentasFalso(),
        notas: RepositorioDeNotasFalso(),
        comprobantes: colaDePrueba(RepositorioDeVentasFalso(), CompartidorFalso()),
        verificacion: RepositorioDeVerificacionFalso(),
        configuracionDian: RepositorioDeConfiguracionDianFalso(),
        repositorioSalud: _RepositorioFijo(),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Panadería La Espiga'), findsOneWidget);
    expect(find.text('Conectado (versión 0.1.0).'), findsOneWidget);
  });
}
