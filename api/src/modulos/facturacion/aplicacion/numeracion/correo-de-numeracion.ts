import type { NivelDeNumeracion } from '../../dominio/index.js';
import type { AvisoDeNumeracion } from '../puertos/alertas-de-numeracion.js';
import type { CorreoSaliente } from '../puertos/enviador-de-correo.js';

const QUE_PASA: Readonly<Record<NivelDeNumeracion, string>> = {
  'por-agotarse': 'se está acabando',
  'por-vencer': 'vence pronto',
  agotada: 'se acabó',
  vencida: 'venció',
};

const CLASE = { factura: 'factura electrónica', pos: 'tiquete POS' } as const;

/** Sin saltos de línea ni caracteres de control, y corto: lo que viene de la base no arma otro correo. */
function limpio(texto: string, largo: number): string {
  return texto.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, largo);
}

function linea(a: AvisoDeNumeracion): string {
  const prefijo = limpio(a.prefijo, 4) || '(sin prefijo)';
  return [
    `- Empresa ${a.empresaId}: la resolución ${limpio(a.numeroDeResolucion, 14)} de ${CLASE[a.clase]} (prefijo ${prefijo}) ${QUE_PASA[a.nivel]}.`,
    `  Quedaban ${a.disponibles} números; vigente hasta ${limpio(a.vigenteHasta, 10)}. Resolución ${a.resolucionId}.`,
  ].join('\n');
}

/**
 * HU-06.07: un solo correo a soporte con las alertas de numeración que tocan en esta pasada (el plan gratis de Brevo
 * tiene tope diario: uno por pasada y no uno por alerta). Solo ids, prefijos y números. La llave de idempotencia sale
 * de las alertas, así que repetir el mismo lote no manda otro correo distinto.
 */
export function correoDeNumeracion(avisos: readonly AvisoDeNumeracion[], para: string): CorreoSaliente {
  const urgentes = avisos.filter((a) => a.nivel === 'agotada' || a.nivel === 'vencida').length;
  const claves = avisos.map((a) => `${a.empresaId}:${a.resolucionId}:${a.nivel}`).sort();
  return {
    para,
    responderA: null,
    nombreDelRemitente: 'Alertas CONTA',
    asunto: `CONTA: ${avisos.length} ${avisos.length === 1 ? 'rango de numeración' : 'rangos de numeración'} por atender${urgentes > 0 ? ` (${urgentes} sin números)` : ''}`,
    texto: [
      'Estas empresas tienen que pedir a la DIAN una resolución nueva y cargarla en «Facturación electrónica»:',
      '',
      ...avisos.map(linea),
      '',
      'El dueño y el contador ya lo ven en la app. Si una resolución se acabó o venció, la empresa no puede facturar con ella.',
    ].join('\n'),
    adjuntos: [],
    idempotencia: `numeracion:${claves.join(',')}`.slice(0, 2000),
  };
}
