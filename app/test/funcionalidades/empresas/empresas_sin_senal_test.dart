import 'package:conta_app/funcionalidades/empresas/datos/empresa_de_json.dart';
import 'package:conta_app/funcionalidades/empresas/datos/repositorio_de_empresas_con_recuerdo.dart';
import 'package:conta_app/funcionalidades/empresas/dominio/empresas.dart';
import 'package:flutter_test/flutter_test.dart';

import 'dobles.dart';

// HU-06.05 (hallazgo B5 del ataque): si la app se abre sin señal, entra con las empresas recordadas para vender.

final _tienda = Empresa(id: 'e1', razonSocial: 'Tienda', membresia: membresiaDe(Rol.cajero));

void main() {
  late RepositorioDeEmpresasFalso api;
  late RecuerdoDeEmpresasEnMemoria recuerdo;
  String? celular = '+573001234567';
  late RepositorioDeEmpresasConRecuerdo repositorio;

  setUp(() {
    api = RepositorioDeEmpresasFalso([_tienda]);
    recuerdo = RecuerdoDeEmpresasEnMemoria();
    celular = '+573001234567';
    repositorio = RepositorioDeEmpresasConRecuerdo(api, recuerdo, celular: () => celular);
  });

  test('con señal recuerda las empresas de la persona; sin señal entrega las recordadas', () async {
    expect(await repositorio.misEmpresas(), isA<Exito<List<Empresa>>>());
    api.sinSenal = true;
    expect(((await repositorio.misEmpresas()) as Exito<List<Empresa>>).valor, [_tienda]);
    expect(((await repositorio.datosDe('e1')) as Exito<Empresa>).valor, _tienda);
  });

  test('sin nada recordado, o para otra persona del celular, sigue «sin conexión»', () async {
    await repositorio.misEmpresas();
    api.sinSenal = true;
    celular = '+573009999999';
    expect(((await repositorio.misEmpresas()) as Rechazo).codigo, Rechazo.sinConexion);
    expect(((await repositorio.datosDe('e1')) as Rechazo).codigo, Rechazo.sinConexion);
  });

  test('otro rechazo (sesión vencida, otra empresa) nunca se tapa con lo recordado', () async {
    await repositorio.misEmpresas();
    api.respuestaAlListar = const Rechazo(sinSesion, 'Vuelve a entrar');
    expect(((await repositorio.misEmpresas()) as Rechazo).codigo, sinSesion);
    expect(((await repositorio.datosDe('e-ajena')) as Rechazo).codigo, 'empresa.no-encontrada');
  });

  test('la empresa recordada se lee igual que la de la API, con su membresía y permisos', () {
    final dueno = Empresa(id: 'e2', razonSocial: 'Panadería', membresia: membresiaDe(Rol.dueno));
    final invitada = Empresa(id: 'e3', razonSocial: 'Droguería', membresia: membresiaDe(Rol.contador, invitada: true));
    for (final e in [dueno, invitada, const Empresa(id: 'e4', razonSocial: 'Sin membresía')]) {
      expect(empresaDeJson(jsonDeEmpresa(e)), e);
    }
  });
}
