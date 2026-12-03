import '../dominio/ventas.dart';

/// Cómo terminó «Confirmar venta»: con su factura en camino, o guardada en el celular porque no había señal (HU-06.05).
sealed class ResultadoDeLaVenta {
  const ResultadoDeLaVenta();
}

final class VentaRegistrada extends ResultadoDeLaVenta {
  const VentaRegistrada(this.venta);
  final VentaEmitida venta;
}

final class VentaGuardadaSinSenal extends ResultadoDeLaVenta {
  const VentaGuardadaSinSenal(this.venta);
  final VentaEnEspera venta;
}
