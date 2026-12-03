// Dominio de la funcionalidad: Dart puro, sin Flutter ni http.

import 'ventas.dart';

/// HU-06.05: los productos que el celular recuerda de cada negocio, para vender sin señal. El precio es solo para
/// mostrar: la API cobra el del catálogo cuando la venta llega.
abstract interface class RecuerdoDeArticulos {
  Future<List<ArticuloEnVenta>> leer(String empresaId);
  Future<void> guardar(String empresaId, List<ArticuloEnVenta> articulos);
}

/// Cuántos productos se recuerdan por negocio.
const maximoDeArticulosRecordados = 500;

/// Busca en la API y, cuando responde, recuerda la lista completa (la búsqueda vacía). Sin conexión, busca en lo
/// recordado: así se sigue vendiendo en modo avión. Cualquier otro rechazo se muestra tal cual.
BuscarArticulos conRecuerdo(BuscarArticulos buscar, RecuerdoDeArticulos recuerdo, String empresaId) => (texto) async {
  final respuesta = await buscar(texto);
  switch (respuesta) {
    case Exito(:final valor):
      if (texto.trim().isEmpty) {
        await recuerdo.guardar(empresaId, valor.take(maximoDeArticulosRecordados).toList()).catchError((Object _) {});
      }
      return respuesta;
    case Rechazo(:final codigo):
      if (codigo != Rechazo.sinConexion) return respuesta;
      final recordados = await recuerdo.leer(empresaId).catchError((Object _) => const <ArticuloEnVenta>[]);
      if (recordados.isEmpty) return respuesta;
      final buscado = texto.trim().toLowerCase();
      return Exito([for (final a in recordados) if (a.nombre.toLowerCase().contains(buscado)) a]);
  }
};
