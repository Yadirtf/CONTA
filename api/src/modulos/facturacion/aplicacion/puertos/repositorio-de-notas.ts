import type { Dinero } from '../../../../compartido/dominio/index.js';
import type { Acreditado, EstadoDelEnvio, NotaDeAjuste, RespuestaDeLaDian, TipoDeNota } from '../../dominio/index.js';

/** El envío a la DIAN del documento de una nota, si ya se firmó y encoló. */
export interface EnvioDeLaNota {
  readonly envioId: string;
  readonly estado: EstadoDelEnvio;
  readonly respuesta: RespuestaDeLaDian | null;
  /** Fallas de comunicación seguidas con la DIAN (HU-06.04): con varias, se muestra «con demora». */
  readonly fallasSeguidas: number;
}

/** Lo que las notas ya hicieron sobre una venta (sin lo vendido, que sale de la venta). */
export interface HistorialDeNotas {
  readonly acreditado: Dinero;
  readonly debitado: Dinero;
  readonly notas: number;
  readonly debitos: number;
}

/** Una nota en la lista de la venta. */
export interface ResumenDeNota {
  readonly nota: NotaDeAjuste;
  /** null si el documento todavía no se firmó ni encoló. */
  readonly estadoDelEnvio: EstadoDelEnvio | null;
}

/**
 * Notas de la empresa de la transacción (HU-06.03). Solo lee e inserta: una nota no se edita ni se borra. RLS limita
 * todo a esa empresa, así que ningún método recibe una empresa.
 */
export interface RepositorioDeNotas {
  conId(id: string): Promise<NotaDeAjuste | null>;
  huellaDe(id: string): Promise<string | null>;
  /**
   * Pone en fila las notas de la empresa hasta el final de la transacción: el tope del día se cuenta sin carreras
   * (hallazgo B3). Se toma antes que el de la venta, siempre en ese orden.
   */
  bloquearEmpresa(): Promise<void>;
  /** Pone en fila las notas de la venta hasta el final de la transacción: el saldo se lee y se gasta sin carreras. */
  bloquearVenta(ventaId: string): Promise<void>;
  /** Lo que las notas crédito ya acreditaron de cada línea de la venta (por su orden). */
  acreditadoDe(ventaId: string): Promise<Map<number, Acreditado>>;
  /** Cuánto acreditaron y debitaron las notas de la venta, con IVA, y cuántas hay. */
  historialDe(ventaId: string): Promise<HistorialDeNotas>;
  contarDesde(fecha: Date): Promise<number>;
  /** Gasta una nota del cupo diario de la persona (todas sus empresas). false, sin gastar, si ya usó `maximo`. */
  consumirCupoDePersona(usuarioId: string, maximo: number): Promise<boolean>;
  /** Guarda la nota y sus líneas. Devuelve false si el id ya existía (otra petición ganó): no guarda nada. */
  guardar(nota: NotaDeAjuste): Promise<boolean>;
  /** Enlaza la nota con su envío. Repetirlo no hace nada. */
  registrarEmision(notaId: string, envioId: string, tipo: TipoDeNota): Promise<void>;
  envioDe(notaId: string): Promise<EnvioDeLaNota | null>;
  /** Las notas de una venta, de la más vieja a la más nueva. */
  deVenta(ventaId: string): Promise<ResumenDeNota[]>;
}
