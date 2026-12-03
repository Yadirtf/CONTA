import type { CorreoSaliente } from '../puertos/enviador-de-correo.js';
import type { AlertaGuardada } from '../puertos/avisos-de-alertas.js';
import type { NivelDeAlerta } from '../puertos/registro-de-alertas.js';

const PARTES_EN_COLOMBIA = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** «4 de diciembre de 2026, 10:00 (hora de Colombia)», igual en cualquier versión de ICU. */
function enHoraDeColombia(fecha: Date): string {
  const p = Object.fromEntries(PARTES_EN_COLOMBIA.formatToParts(fecha).map((x) => [x.type, x.value]));
  return `${p['day']} de ${p['month']} de ${p['year']}, ${p['hour']}:${p['minute']} (hora de Colombia)`;
}

const ASUNTO: Readonly<Record<NivelDeAlerta, string>> = {
  'por-vencer': 'se acerca el plazo de contingencia',
  vencido: 'venció el plazo de contingencia',
};

/**
 * HU-06.04: el correo a soporte de una alerta. Lleva solo el número del documento, la empresa (id) y las horas:
 * ni montos ni datos del comprador. La llave de idempotencia es la de la alerta, igual en todos sus intentos.
 */
export function correoDeAlerta(
  alerta: { empresaId: string; envioId: string; nivel: NivelDeAlerta },
  guardada: AlertaGuardada,
  para: string,
): CorreoSaliente {
  const vence = enHoraDeColombia(guardada.venceEn);
  // Hallazgo I2: el número viene de la base; sin saltos de línea ni caracteres de control, y corto.
  const numero = guardada.numeroDelDocumento.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 20) || '(sin número)';
  const situacion =
    alerta.nivel === 'vencido'
      ? `pasó el plazo legal (${vence}) y la DIAN todavía no lo ha recibido.`
      : `debe llegar a la DIAN antes de ${vence} y todavía no lo ha recibido.`;
  return {
    para,
    responderA: null,
    nombreDelRemitente: 'Alertas CONTA',
    asunto: `CONTA: ${numero}, ${ASUNTO[alerta.nivel]}`,
    texto: [
      `El documento ${numero} ${situacion}`,
      'CONTA lo sigue reintentando solo. Revisa si la DIAN está caída o si falta configurar algo de la empresa.',
      '',
      `Empresa: ${alerta.empresaId}`,
      `Envío: ${alerta.envioId}`,
    ].join('\n'),
    adjuntos: [],
    idempotencia: `alerta:${alerta.empresaId}:${alerta.envioId}:${alerta.nivel}`,
  };
}

/** Tope de intentos contados (CHECK de 0014); después se sigue intentando cada 6 horas. */
export const MAXIMO_DE_INTENTOS_DE_AVISO = 100;

/** Mientras se manda un aviso, nadie más lo toma. */
export const RESERVA_DEL_AVISO_MS = 5 * 60_000;

/** Espera tras un aviso que no salió: 5 min, 10 min, 20 min... hasta 6 horas. */
export function esperaDelAviso(intentos: number): number {
  return Math.min(5 * 60_000 * 2 ** Math.max(0, intentos - 1), 6 * 60 * 60_000);
}
