import { Nit } from '../../../../../compartido/dominio/index.js';
import type { ConfiguracionDian } from '../../../aplicacion/puertos/generador-de-documento-electronico.js';
import type { Factura, NotaElectronica } from '../../../dominio/index.js';
import { el, grupo, type NodoXml } from '../xml/escritor-xml.js';
import { AGENCIA_DIAN, NIT_DIAN, URL_DE_CONSULTA } from './constantes-dian.js';
import { codigoDeSeguridadDelSoftware } from './cufe.js';

/**
 * ext:UBLExtensions con la extensión de la DIAN (sts:DianExtensions, anexo 6.1) y, en el tiquete POS, sus tres
 * extensiones propias (`adicionales`). La firma va en una última UBLExtension que agrega el firmador (HU-02.02).
 */
export function extensionesDian(
  factura: Factura,
  configuracion: ConfiguracionDian,
  cufe: string,
  adicionales: readonly NodoXml[] = [],
): NodoXml {
  return extensiones(controlDeNumeracion(factura), factura.numero.aTexto(), configuracion, cufe, adicionales);
}

/**
 * Las de una nota crédito o débito (HU-06.03): sin sts:InvoiceControl, porque la DIAN no autoriza rangos para las
 * notas (anexo 13.2 y 13.3); el resto es igual a la factura, con su CUDE en el QR.
 */
export function extensionesDianDeNota(nota: NotaElectronica, configuracion: ConfiguracionDian, cude: string): NodoXml {
  return extensiones(false, nota.numero.aTexto(), configuracion, cude, []);
}

function extensiones(
  control: NodoXml | false,
  numero: string,
  configuracion: ConfiguracionDian,
  cufe: string,
  adicionales: readonly NodoXml[],
): NodoXml {
  return grupo('ext:UBLExtensions', [
    grupo('ext:UBLExtension', [
      grupo('ext:ExtensionContent', [
        grupo('sts:DianExtensions', [
          control,
          grupo('sts:InvoiceSource', [
            el('cbc:IdentificationCode', 'CO', {
              listAgencyID: '6',
              listAgencyName: 'United Nations Economic Commission for Europe',
              listSchemeURI: 'urn:oasis:names:specification:ubl:codelist:gc:CountryIdentificationCode-2.1',
            }),
          ]),
          proveedorDelSoftware(configuracion),
          el(
            'sts:SoftwareSecurityCode',
            codigoDeSeguridadDelSoftware(configuracion.idSoftware, configuracion.pinSoftware, numero),
            AGENCIA_DIAN,
          ),
          grupo('sts:AuthorizationProvider', [
            el('sts:AuthorizationProviderID', NIT_DIAN.numero, atributosDeNit(NIT_DIAN)),
          ]),
          el('sts:QRCode', `${URL_DE_CONSULTA[configuracion.ambiente]}?documentkey=${cufe}`),
        ]),
      ]),
    ]),
    ...adicionales,
  ]);
}

/** Resolución de numeración que autoriza el documento (sts:InvoiceControl): la factura y el POS la llevan (DEAB04). */
function controlDeNumeracion({ resolucion }: Factura): NodoXml {
  return grupo('sts:InvoiceControl', [
    el('sts:InvoiceAuthorization', resolucion.numero),
    grupo('sts:AuthorizationPeriod', [
      el('cbc:StartDate', resolucion.vigenteDesde),
      el('cbc:EndDate', resolucion.vigenteHasta),
    ]),
    grupo('sts:AuthorizedInvoices', [
      resolucion.prefijo !== '' && el('sts:Prefix', resolucion.prefijo),
      el('sts:From', String(resolucion.desde)),
      el('sts:To', String(resolucion.hasta)),
    ]),
  ]);
}

function proveedorDelSoftware(configuracion: ConfiguracionDian): NodoXml {
  const proveedor = Nit.de(configuracion.nitProveedorSoftware);
  return grupo('sts:SoftwareProvider', [
    el('sts:ProviderID', proveedor.numero, atributosDeNit(proveedor)),
    el('sts:SoftwareID', configuracion.idSoftware, AGENCIA_DIAN),
  ]);
}

/** El anexo pide el dígito de verificación en schemeID y el tipo de documento (31, NIT) en schemeName. */
function atributosDeNit(nit: Nit): Record<string, string> {
  return {
    ...AGENCIA_DIAN,
    schemeID: String(nit.digitoVerificacion),
    schemeName: '31',
  };
}
