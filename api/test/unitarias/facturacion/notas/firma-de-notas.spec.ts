import { lineasDeCredito, type PedidoDeNota } from '../../../../src/modulos/facturacion/dominio/index.js';
import { DocumentoNoFirmable } from '../../../../src/modulos/facturacion/aplicacion/firma/errores-de-firma.js';
import { GeneradorUblDian } from '../../../../src/modulos/facturacion/infraestructura/dian-directa/ubl/generador-ubl-dian.js';
import { erroresDeLaFirma } from '../../../recursos/dian/validador-xsd.js';
import { configuracionDePrueba, emisorDePrueba } from '../datos-de-prueba.js';
import { certificadoDe, firmador, juegoDeCertificados } from '../firma/apoyo.js';
import { notaCredito, pedido, referenciaDePrueba, ventaDePrueba } from './datos-de-notas.js';

// HU-06.03: el firmador XAdES acepta la raíz CreditNote (y DebitNote) con una sola extensión, la de la DIAN.

const juego = juegoDeCertificados();
const venta = ventaDePrueba();
const lineas = lineasDeCredito(venta.datos.lineas, pedido() as Extract<PedidoDeNota, { tipo: 'credito' }>, new Map());
const { xml } = new GeneradorUblDian().generarNota(
  notaCredito(lineas).aDocumento(emisorDePrueba(), venta, referenciaDePrueba()),
  configuracionDePrueba(),
);
const firmar = (documento: string) => () => firmador().firmar(documento, certificadoDe(juego));

describe('firma de las notas (HU-06.03)', () => {
  it('firma la nota crédito en su segunda extensión y la firma valida contra XAdES', async () => {
    const firmado = firmar(xml)();
    expect(firmado).toContain('</ext:ExtensionContent></ext:UBLExtension><ext:UBLExtension><ext:ExtensionContent><ds:Signature');
    expect(await erroresDeLaFirma(firmado)).toEqual([]);
  });

  it('rechaza una nota con extensiones de más, una raíz con otro espacio o una nota dentro de otra', () => {
    const conPos = xml.replace(
      '</ext:UBLExtensions>',
      '<ext:UBLExtension><ext:ExtensionContent><x xmlns="urn:x"/></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>',
    );
    expect(firmar(conPos)).toThrow(/extensiones que no corresponden/);
    expect(firmar(xml.replace('xsd:CreditNote-2"', 'xsd:Invoice-2"'))).toThrow(/no es una factura UBL/);
    const anidada = xml.replace(
      '<cbc:UBLVersionID>',
      '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"/><cbc:UBLVersionID>',
    );
    expect(firmar(anidada)).toThrow(DocumentoNoFirmable);
  });
});
