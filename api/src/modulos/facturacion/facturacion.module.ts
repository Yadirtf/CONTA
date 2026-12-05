import { Module } from '@nestjs/common';
import { RELOJ, type Reloj } from '../../compartido/aplicacion/index.js';
import { RelojDelSistema } from '../../compartido/infraestructura/reloj-del-sistema.js';
import { CatalogoModule } from '../catalogo/index.js';
import { EmpresasModule } from '../empresas/index.js';
import { IdentidadModule } from '../identidad/index.js';
import { PROVEEDORES_DE_ALERTAS } from './composicion-alertas.js';
import { PROVEEDORES_DE_NUMERACION } from './composicion-numeracion.js';
import { PROVEEDORES_DE_ENVIO_DIAN } from './composicion-envio-dian.js';
import { PROVEEDORES_DE_VENTAS } from './composicion-ventas.js';
import { PROVEEDORES_DE_NOTAS } from './composicion-notas.js';
import { PROVEEDORES_DE_COMPROBANTES } from './composicion-comprobantes.js';
import { PROVEEDORES_DE_CONFIGURACION_DIAN } from './composicion-configuracion-dian.js';
import { SolicitarEnvioDian } from './aplicacion/comandos/solicitar-envio-dian.js';
import { FirmarDocumentoElectronico } from './aplicacion/comandos/firmar-documento-electronico.js';
import { GenerarXmlFactura } from './aplicacion/comandos/generar-xml-factura.js';
import { FIRMADOR_DE_DOCUMENTOS, type FirmadorDeDocumentos } from './aplicacion/puertos/firmador-de-documentos.js';
import {
  GENERADOR_DE_DOCUMENTO_ELECTRONICO,
  type GeneradorDeDocumentoElectronico,
} from './aplicacion/puertos/generador-de-documento-electronico.js';
import { FirmadorXadesDian } from './infraestructura/dian-directa/firma/firmador-xades-dian.js';
import { GeneradorUblDian } from './infraestructura/dian-directa/ubl/generador-ubl-dian.js';
import { AlertasInternasController } from './presentacion/http/alertas-internas.controller.js';
import { TrabajosInternosController } from './presentacion/http/trabajos-internos.controller.js';
import { ComprobanteController } from './presentacion/http/ventas/comprobante.controller.js';
import { ConfiguracionDianController } from './presentacion/http/configuracion/configuracion-dian.controller.js';
import { VentasController } from './presentacion/http/ventas/ventas.controller.js';
import { VentasSinConexionController } from './presentacion/http/ventas/ventas-sin-conexion.controller.js';
import { NotasController } from './presentacion/http/notas/notas.controller.js';
import { NumeracionController } from './presentacion/http/numeracion/numeracion.controller.js';

// Composición: los puertos del generador y del firmador apuntan a la conexión directa con la DIAN
// (UBL 2.1 y XAdES-EPES). El proveedor de respaldo (HU-06.06) será otro adaptador de los mismos puertos.
// El envío a la DIAN se compone aparte, en composicion-envio-dian.ts, las ventas (HU-06.01) en composicion-ventas.ts
// el comprobante con su correo (HU-06.08) en composicion-comprobantes.ts y la configuración DIAN del dueño
// (HU-07.04) en composicion-configuracion-dian.ts, las notas crédito y débito (HU-06.03) en composicion-notas.ts y
// las alertas de rango de la numeración (HU-06.07) en composicion-numeracion.ts.
// EmpresasModule decide en qué empresa corre cada petición; CatalogoModule entrega lo que se vende; IdentidadModule
// dice quién cobró cada serie sin internet.
@Module({
  imports: [EmpresasModule, CatalogoModule, IdentidadModule],
  controllers: [
    TrabajosInternosController,
    AlertasInternasController,
    VentasController,
    VentasSinConexionController,
    NotasController,
    ComprobanteController,
    ConfiguracionDianController,
    NumeracionController,
  ],
  providers: [
    ...PROVEEDORES_DE_ENVIO_DIAN,
    ...PROVEEDORES_DE_VENTAS,
    ...PROVEEDORES_DE_NOTAS,
    ...PROVEEDORES_DE_COMPROBANTES,
    ...PROVEEDORES_DE_CONFIGURACION_DIAN,
    ...PROVEEDORES_DE_ALERTAS,
    ...PROVEEDORES_DE_NUMERACION,
    { provide: RELOJ, useClass: RelojDelSistema },
    { provide: GENERADOR_DE_DOCUMENTO_ELECTRONICO, useClass: GeneradorUblDian },
    {
      provide: FIRMADOR_DE_DOCUMENTOS,
      useFactory: (reloj: Reloj) => new FirmadorXadesDian(reloj),
      inject: [RELOJ],
    },
    {
      provide: GenerarXmlFactura,
      useFactory: (generador: GeneradorDeDocumentoElectronico) => new GenerarXmlFactura(generador),
      inject: [GENERADOR_DE_DOCUMENTO_ELECTRONICO],
    },
    {
      provide: FirmarDocumentoElectronico,
      useFactory: (firmador: FirmadorDeDocumentos) => new FirmarDocumentoElectronico(firmador),
      inject: [FIRMADOR_DE_DOCUMENTOS],
    },
  ],
  exports: [GenerarXmlFactura, FirmarDocumentoElectronico, SolicitarEnvioDian],
})
export class FacturacionModule {}
