// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

import 'empresas.dart';

/// HU-06.05: las empresas de una persona recordadas en el celular, para entrar a vender aunque la app se abra sin
/// señal. Lo que se recuerda solo muestra botones: la API vuelve a revisar cada permiso cuando llegan las ventas.
abstract interface class RecuerdoDeEmpresas {
  /// null si esta persona no tiene nada recordado (o no se puede leer).
  Future<List<Empresa>?> leer(String celular);
  Future<void> guardar(String celular, List<Empresa> empresas);
}
