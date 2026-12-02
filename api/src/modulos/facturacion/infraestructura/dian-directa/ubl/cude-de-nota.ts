import type { ConfiguracionDian } from '../../../aplicacion/puertos/generador-de-documento-electronico.js';
import type { NotaElectronica } from '../../../dominio/index.js';
import { calcularCufe } from './cufe.js';
import { monto } from './montos.js';

/**
 * CUDE de la nota crédito o débito (anexo técnico 1.9, 11.4): la misma cadena y el mismo SHA-384 del CUFE, con los
 * textos de la nota y el PIN del software en lugar de la clave técnica.
 */
export function cudeDeLaNota(nota: NotaElectronica, configuracion: ConfiguracionDian, ambiente: '1' | '2'): string {
  return calcularCufe({
    numero: nota.numero.aTexto(),
    fecha: nota.emision.fecha,
    hora: nota.emision.hora,
    valorBruto: monto(nota.totalBruto),
    iva: monto(nota.totalIva),
    inc: '0.00',
    ica: '0.00',
    total: monto(nota.total),
    nitEmisor: nota.emisor.identificacion.numero,
    identificacionAdquirente: nota.adquirente.identificacion.numero,
    claveTecnica: configuracion.pinSoftware,
    ambiente,
  });
}
