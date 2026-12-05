import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'funcionalidades/acceso/datos/almacen_de_sesion_seguro.dart';
import 'funcionalidades/acceso/datos/repositorio_de_acceso_http.dart';
import 'funcionalidades/acceso/presentacion/controlador_de_acceso.dart';
import 'funcionalidades/clientes/datos/repositorio_de_clientes_http.dart';
import 'funcionalidades/configuracion_dian/datos/repositorio_de_configuracion_dian_http.dart';
import 'funcionalidades/empresas/datos/recuerdo_de_empresas_seguro.dart';
import 'funcionalidades/empresas/datos/repositorio_de_empresas_con_recuerdo.dart';
import 'funcionalidades/empresas/datos/repositorio_de_empresas_http.dart';
import 'funcionalidades/miembros/datos/repositorio_de_miembros_http.dart';
import 'funcionalidades/productos/datos/repositorio_de_productos_http.dart';
import 'funcionalidades/salud/datos/repositorio_salud_http.dart';
import 'funcionalidades/notas/datos/repositorio_de_notas_http.dart';
import 'funcionalidades/ventas/datos/almacenes_sin_conexion_seguros.dart';
import 'funcionalidades/ventas/datos/compartidor_del_telefono.dart';
import 'funcionalidades/ventas/datos/repositorio_de_ventas_http.dart';
import 'funcionalidades/numeracion/datos/numeracion_http.dart';
import 'funcionalidades/ventas/datos/trazabilidad_sin_conexion_http.dart';
import 'funcionalidades/ventas/presentacion/cola_de_comprobantes.dart';
import 'funcionalidades/ventas/presentacion/sincronizador_de_ventas.dart';
import 'funcionalidades/verificacion/datos/repositorio_de_verificacion_http.dart';
import 'nucleo/configuracion.dart';

void main() {
  final acceso = ControladorDeAcceso(RepositorioDeAccesoHttp(Configuracion.urlApi), AlmacenDeSesionSeguro());
  String? token() => acceso.sesion?.token;
  String? celular() => acceso.sesion?.celular;
  final ventas = RepositorioDeVentasHttp(Configuracion.urlApi, token: token);
  final empresas = RepositorioDeEmpresasHttp(Configuracion.urlApi, token: token);
  // HU-06.05: las ventas cobradas sin señal esperan cifradas en el celular y salen solas al volver la conexión. Solo
  // en el teléfono: en el navegador el almacén no tiene cifrado real (su clave queda en el mismo navegador).
  final sinConexion = kIsWeb
      ? null
      : SincronizadorDeVentas(ventas, AlmacenDelCuadernoSeguro(), celular: celular, nuevoDispositivo: dispositivoNuevo);
  if (sinConexion != null) {
    acceso.addListener(sinConexion.enviar);
    sinConexion.abrir();
  }
  runApp(
    ContaApp(
      acceso: acceso,
      // HU-06.05: si la app se abre sin señal, entra con las empresas recordadas para poder vender.
      empresas: kIsWeb ? empresas : RepositorioDeEmpresasConRecuerdo(empresas, RecuerdoDeEmpresasSeguro(), celular: celular),
      miembros: RepositorioDeMiembrosHttp(Configuracion.urlApi, token: token),
      clientes: RepositorioDeClientesHttp(Configuracion.urlApi, token: token),
      productos: RepositorioDeProductosHttp(Configuracion.urlApi, token: token),
      ventas: ventas,
      notas: RepositorioDeNotasHttp(Configuracion.urlApi, token: token),
      comprobantes: ColaDeComprobantes(ventas, CompartidorDelTelefono()),
      sinConexion: sinConexion,
      articulosRecordados: kIsWeb ? null : RecuerdoDeArticulosSeguro(),
      trazabilidad: TrazabilidadSinConexionHttp(Configuracion.urlApi, token: token),
      numeracion: NumeracionHttp(Configuracion.urlApi, token: token),
      verificacion: RepositorioDeVerificacionHttp(Configuracion.urlApi, token: token),
      configuracionDian: RepositorioDeConfiguracionDianHttp(Configuracion.urlApi, token: token),
      repositorioSalud: RepositorioSaludHttp(Configuracion.urlApi),
    ),
  );
}
