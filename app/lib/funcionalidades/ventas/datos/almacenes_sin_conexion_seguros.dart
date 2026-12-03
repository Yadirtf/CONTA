import 'dart:convert';
import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../nucleo/almacen_del_celular.dart';
import '../dominio/ventas.dart';
import 'cuaderno_de_json.dart';

/// HU-06.05: el cuaderno de ventas sin conexión en el almacén cifrado del sistema (Keystore en Android). Si el texto
/// guardado no se puede leer, lanza: nunca se empieza un cuaderno nuevo encima de ventas que esperan.
class AlmacenDelCuadernoSeguro implements AlmacenDelCuaderno {
  AlmacenDelCuadernoSeguro([FlutterSecureStorage? almacen]) : _almacen = almacen ?? almacenDelCelular;

  final FlutterSecureStorage _almacen;
  static const _clave = 'conta.ventas-sin-conexion';

  @override
  Future<CuadernoSinConexion?> leer() async {
    final texto = await _almacen.read(key: _clave);
    return texto == null ? null : cuadernoDeJson(jsonDecode(texto));
  }

  @override
  Future<void> guardar(CuadernoSinConexion cuaderno) =>
      _almacen.write(key: _clave, value: jsonEncode(jsonDeCuaderno(cuaderno)));
}

/// Un dispositivo nuevo para este celular: 8 hexadecimales al azar, en mayúsculas.
String dispositivoNuevo([Random? azar]) {
  final r = azar ?? Random.secure();
  return List.generate(8, (_) => r.nextInt(16).toRadixString(16)).join().toUpperCase();
}

/// HU-06.05: los productos recordados de cada negocio, también cifrados (los precios del negocio no quedan a la vista).
class RecuerdoDeArticulosSeguro implements RecuerdoDeArticulos {
  RecuerdoDeArticulosSeguro([FlutterSecureStorage? almacen]) : _almacen = almacen ?? almacenDelCelular;

  final FlutterSecureStorage _almacen;
  static String _clave(String empresaId) => 'conta.articulos.$empresaId';

  @override
  Future<List<ArticuloEnVenta>> leer(String empresaId) async {
    final texto = await _almacen.read(key: _clave(empresaId));
    if (texto == null) return const [];
    return [
      for (final a in jsonDecode(texto) as List)
        ArticuloEnVenta(id: (a as Map)['id'] as String, nombre: a['nombre'] as String, precio: a['precio'] as String),
    ];
  }

  @override
  Future<void> guardar(String empresaId, List<ArticuloEnVenta> articulos) => _almacen.write(
    key: _clave(empresaId),
    value: jsonEncode([for (final a in articulos) {'id': a.id, 'nombre': a.nombre, 'precio': a.precio}]),
  );
}
