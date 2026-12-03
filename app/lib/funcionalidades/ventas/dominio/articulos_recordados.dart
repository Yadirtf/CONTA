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

/// Busca en la API y, cuando responde, suma lo encontrado a lo recordado (lo más reciente primero, con su precio
/// nuevo). La API entrega de a 50 productos por búsqueda: cada búsqueda con señal amplía lo que se puede vender sin
/// ella. Sin conexión, busca en lo recordado: así se sigue vendiendo en modo avión. Cualquier otro rechazo se muestra
/// tal cual.
BuscarArticulos conRecuerdo(BuscarArticulos buscar, RecuerdoDeArticulos recuerdo, String empresaId) => (texto) async {
  final respuesta = await buscar(texto);
  switch (respuesta) {
    case Exito(:final valor):
      if (valor.isNotEmpty) {
        final antes = await recuerdo.leer(empresaId).catchError((Object _) => const <ArticuloEnVenta>[]);
        await recuerdo.guardar(empresaId, juntarRecordados(valor, antes)).catchError((Object _) {});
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

/// Los recién encontrados primero y después los que ya estaban, sin repetir un producto, hasta el tope.
List<ArticuloEnVenta> juntarRecordados(List<ArticuloEnVenta> nuevos, List<ArticuloEnVenta> antes) {
  final vistos = <String>{};
  return [
    for (final a in [...nuevos, ...antes])
      if (vistos.add(a.id)) a,
  ].take(maximoDeArticulosRecordados).toList();
}
