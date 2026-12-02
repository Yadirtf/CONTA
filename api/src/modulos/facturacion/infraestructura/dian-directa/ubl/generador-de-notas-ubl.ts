import type { ConfiguracionDian, DocumentoElectronico } from '../../../aplicacion/puertos/generador-de-documento-electronico.js';
import type { NotaElectronica } from '../../../dominio/index.js';
import { el, grupo, serializar } from '../xml/escritor-xml.js';
import { CODIGO_DE_AMBIENTE, ESPACIOS_DE_NOMBRES } from './constantes-dian.js';
import { cudeDeLaNota } from './cude-de-nota.js';
import { extensionesDianDeNota } from './extensiones-dian.js';
import { totalDeIva } from './impuestos-ubl.js';
import { lineaUbl } from './linea-ubl.js';
import { participanteUbl } from './participante-ubl.js';
import { PERFILES_DE_NOTA } from './perfil-de-nota.js';
import { discrepanciaUbl, referenciaALaFacturaUbl } from './referencia-ubl.js';
import { formaDePagoUbl, totalesUbl } from './totales-ubl.js';

/**
 * Nota crédito o débito electrónica sin firmar (anexo técnico 1.9, secciones 13.2 y 13.3; HU-06.03). Solo ordena las
 * secciones, que comparte con la factura salvo la referencia y el perfil. El orden sigue UBL-CreditNote-2.1.xsd y
 * UBL-DebitNote-2.1.xsd, y la prueba lo valida contra los dos esquemas.
 */
export function generarNotaUbl(nota: NotaElectronica, configuracion: ConfiguracionDian): DocumentoElectronico {
  if (!/^[\w-]{1,100}$/.test(configuracion.idSoftware)) throw new Error('Configuración DIAN: falta el identificador del software');
  if (!/^\S{1,100}$/.test(configuracion.pinSoftware)) throw new Error('Configuración DIAN: falta el PIN del software');
  const ambiente = CODIGO_DE_AMBIENTE[configuracion.ambiente];
  const perfil = PERFILES_DE_NOTA[nota.tipo];
  const cude = cudeDeLaNota(nota, configuracion, ambiente);
  const xml = serializar(
    grupo(
      perfil.raiz,
      [
        extensionesDianDeNota(nota, configuracion, cude),
        el('cbc:UBLVersionID', 'UBL 2.1'),
        el('cbc:CustomizationID', perfil.personalizacion),
        el('cbc:ProfileID', perfil.perfil),
        el('cbc:ProfileExecutionID', ambiente),
        el('cbc:ID', nota.numero.aTexto()),
        el('cbc:UUID', cude, { schemeID: ambiente, schemeName: 'CUDE-SHA384' }),
        el('cbc:IssueDate', nota.emision.fecha),
        el('cbc:IssueTime', nota.emision.hora),
        perfil.codigoDeTipo !== null && el('cbc:CreditNoteTypeCode', perfil.codigoDeTipo),
        el('cbc:DocumentCurrencyCode', 'COP'),
        el('cbc:LineCountNumeric', String(nota.lineas.length)),
        discrepanciaUbl(nota),
        referenciaALaFacturaUbl(nota),
        participanteUbl('cac:AccountingSupplierParty', nota.emisor),
        participanteUbl('cac:AccountingCustomerParty', nota.adquirente),
        formaDePagoUbl(nota),
        nota.subtotalesIva.length > 0 && totalDeIva(nota.totalIva, nota.subtotalesIva),
        totalesUbl(nota, perfil.total),
        ...nota.lineas.map((l, i) => lineaUbl(l, i, perfil.nombresDeLinea)),
      ],
      { ...ESPACIOS_DE_NOMBRES, xmlns: perfil.espacio },
    ),
  );
  return { xml, cufe: cude };
}
