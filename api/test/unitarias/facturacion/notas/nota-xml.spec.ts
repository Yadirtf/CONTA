import {
  cargosDeDebito,
  lineasDeCredito,
  NotaDeAjuste,
  NumeroDeFactura,
  type PedidoDeNota,
} from '../../../../src/modulos/facturacion/dominio/index.js';
import { calcularCufe, codigoDeSeguridadDelSoftware } from '../../../../src/modulos/facturacion/infraestructura/dian-directa/ubl/cufe.js';
import { GeneradorUblDian } from '../../../../src/modulos/facturacion/infraestructura/dian-directa/ubl/generador-ubl-dian.js';
import { erroresContraUblNota, erroresDeExtensionesDian } from '../../../recursos/dian/validador-xsd.js';
import { configuracionDePrueba, emisorDePrueba } from '../datos-de-prueba.js';
import { CUFE, notaCredito, pedido, referenciaDePrueba, ventaDePrueba } from './datos-de-notas.js';

const generador = new GeneradorUblDian();
const venta = ventaDePrueba();
const configuracion = configuracionDePrueba();

function texto(xml: string, nombre: string, desde = 0): string {
  const m = new RegExp(`<${nombre}(?: [^>]*)?>([^<]*)</${nombre}>`).exec(xml.slice(desde));
  if (!m?.[1]) throw new Error(`No está ${nombre}`);
  return m[1];
}

const conocido = /Element '\{dian:gov:co:facturaelectronica:Structures-2-1\}(ProviderID|AuthorizationProviderID)', attribute 'schemeID': \[facet 'enumeration'\]/;

function notaDebito(): NotaDeAjuste {
  return NotaDeAjuste.registrar({
    ...notaCredito(lineasDeCredito(venta.datos.lineas, pedido() as Extract<PedidoDeNota, { tipo: 'credito' }>, new Map())).datos,
    tipo: 'debito',
    concepto: 'intereses',
    numero: NumeroDeFactura.de('ND', 7),
    lineas: cargosDeDebito([
      { descripcion: 'Intereses de mora', valor: '11900', tipoDeIva: 'gravado', tarifaIva: '19' },
      { descripcion: 'Gastos de cobranza', valor: '5000', tipoDeIva: 'excluido', tarifaIva: null },
    ]),
  });
}

describe('XML de la nota crédito (HU-06.03)', () => {
  const anulacion = notaCredito(
    lineasDeCredito(venta.datos.lineas, pedido({ concepto: 'anulacion', lineas: [] }) as Extract<PedidoDeNota, { tipo: 'credito' }>, new Map()),
    12,
  );
  const documento = NotaDeAjuste.guardada({ ...anulacion.datos, concepto: 'anulacion' }).aDocumento(emisorDePrueba(), venta, referenciaDePrueba());
  const { xml, cufe: cude } = generador.generarNota(documento, configuracion);

  it('valida contra UBL-CreditNote-2.1.xsd y sus extensiones contra el esquema de la DIAN', async () => {
    expect(await erroresContraUblNota(xml, 'CreditNote')).toEqual([]);
    const errores = await erroresDeExtensionesDian(xml);
    expect(errores.filter((e) => !conocido.test(e))).toEqual([]);
  });

  it('lleva el perfil, el tipo 91, el concepto y la factura que corrige con su CUFE', () => {
    expect(xml).toContain('?><CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"');
    expect(texto(xml, 'cbc:CustomizationID')).toBe('20');
    expect(texto(xml, 'cbc:ProfileID')).toBe('DIAN 2.1: Nota Crédito de Factura Electrónica de Venta');
    expect(texto(xml, 'cbc:CreditNoteTypeCode')).toBe('91');
    expect(texto(xml, 'cbc:ResponseCode')).toBe('2');
    expect(texto(xml, 'cbc:Description')).toBe('El cliente devolvió una gaseosa');
    expect(xml).toContain(`<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>SETP990000010</cbc:ID><cbc:UUID schemeName="CUFE-SHA384">${CUFE}</cbc:UUID><cbc:IssueDate>2026-11-20</cbc:IssueDate>`);
    expect(xml).toContain('<cbc:CreditedQuantity unitCode="94">3</cbc:CreditedQuantity>');
    expect(xml).not.toContain('sts:InvoiceControl');
    expect(xml).not.toContain('InvoiceLine');
  });

  it('el CUDE usa los valores del XML y el PIN del software, nunca la clave técnica', () => {
    const total = xml.indexOf('<cac:LegalMonetaryTotal>');
    const esperado = calcularCufe({
      numero: 'NC12',
      fecha: texto(xml, 'cbc:IssueDate'),
      hora: texto(xml, 'cbc:IssueTime'),
      valorBruto: texto(xml, 'cbc:LineExtensionAmount', total),
      iva: texto(xml, 'cbc:TaxAmount', xml.indexOf('<cac:TaxTotal>')),
      inc: '0.00',
      ica: '0.00',
      total: texto(xml, 'cbc:PayableAmount'),
      nitEmisor: '900373076',
      identificacionAdquirente: '800199436',
      claveTecnica: configuracion.pinSoftware,
      ambiente: '2',
    });
    expect(cude).toBe(esperado);
    expect(texto(xml, 'cbc:PayableAmount')).toBe('13900.00');
    expect(xml).toContain(`schemeName="CUDE-SHA384">${cude}</cbc:UUID>`);
    expect(xml).toContain(`documentkey=${cude}`);
    expect(texto(xml, 'sts:SoftwareSecurityCode')).toBe(codigoDeSeguridadDelSoftware(configuracion.idSoftware, configuracion.pinSoftware, 'NC12'));
    expect(xml).not.toContain(configuracion.pinSoftware + '<');
    expect(xml).not.toContain(configuracion.claveTecnica);
  });

  it('es determinista: la misma nota da el mismo XML', () => {
    expect(generador.generarNota(documento, configuracion).xml).toBe(xml);
  });
});

describe('XML de la nota débito (HU-06.03)', () => {
  const { xml } = generador.generarNota(notaDebito().aDocumento(emisorDePrueba(), venta, referenciaDePrueba()), configuracion);

  it('valida contra UBL-DebitNote-2.1.xsd con RequestedMonetaryTotal y sin código de tipo', async () => {
    expect(await erroresContraUblNota(xml, 'DebitNote')).toEqual([]);
    expect(xml).toContain('?><DebitNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2"');
    expect(texto(xml, 'cbc:CustomizationID')).toBe('30');
    expect(xml).toContain('<cac:RequestedMonetaryTotal>');
    expect(xml).not.toContain('TypeCode');
    expect(xml).toContain('<cbc:DebitedQuantity unitCode="94">1</cbc:DebitedQuantity>');
    expect(texto(xml, 'cbc:PayableAmount')).toBe('16900.00');
    expect(texto(xml, 'cbc:TaxExclusiveAmount')).toBe('10000.00');
  });

  it('se niega a generar sin el PIN del software', () => {
    const documento = notaDebito().aDocumento(emisorDePrueba(), venta, referenciaDePrueba());
    expect(() => generador.generarNota(documento, { ...configuracion, pinSoftware: '' })).toThrow('PIN');
  });
});
