import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../nucleo/almacen_del_celular.dart';
import '../dominio/empresas.dart';
import '../dominio/recuerdo_de_empresas.dart';
import 'empresa_de_json.dart';

/// HU-06.05: las empresas de cada persona, cifradas en el almacén del celular.
class RecuerdoDeEmpresasSeguro implements RecuerdoDeEmpresas {
  RecuerdoDeEmpresasSeguro([FlutterSecureStorage? almacen]) : _almacen = almacen ?? almacenDelCelular;

  final FlutterSecureStorage _almacen;
  static String _clave(String celular) => 'conta.empresas.$celular';

  @override
  Future<List<Empresa>?> leer(String celular) async {
    try {
      final texto = await _almacen.read(key: _clave(celular));
      return texto == null ? null : [for (final e in jsonDecode(texto) as List) empresaDeJson(e as Map)];
    } on Object {
      return null;
    }
  }

  @override
  Future<void> guardar(String celular, List<Empresa> empresas) =>
      _almacen.write(key: _clave(celular), value: jsonEncode([for (final e in empresas) jsonDeEmpresa(e)]));
}
