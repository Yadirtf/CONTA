import type { ContextoEmpresa, Reloj, UnidadDeTrabajo } from '../../../../compartido/aplicacion/index.js';
import { MomentoDeEmision, type TipoDeDocumentoEnviado, type TipoDeNota } from '../../dominio/index.js';
import { facturaNoAceptada, notaNoEncontrada } from '../notas/errores-de-nota.js';
import type { GeneradorDeDocumentoElectronico } from '../puertos/generador-de-documento-electronico.js';
import type { ProveedorDeAccesoDian } from '../puertos/proveedor-de-acceso-dian.js';
import type { ProveedorDeConfiguracionDian } from '../puertos/proveedor-de-configuracion-dian.js';
import type { RepositoriosDeNota } from '../puertos/repositorios-de-nota.js';
import { facturacionNoHabilitada, ventaNoEncontrada } from '../ventas/errores-de-venta.js';
import { codigoDeFalla, siguienteIntento } from '../ventas/falla-de-emision.js';
import type { FirmarDocumentoElectronico } from './firmar-documento-electronico.js';
import type { SolicitarEnvioDian } from './solicitar-envio-dian.js';

const TIPO_ENVIADO: Record<TipoDeNota, TipoDeDocumentoEnviado> = { credito: 'nota-credito', debito: 'nota-debito' };

/**
 * HU-06.03: arma la nota electrónica de una nota ya guardada, la firma y la deja en la cola de la DIAN. Se puede
 * repetir sin daño: la nota sale igual (mismo CUDE), la solicitud es idempotente por CUDE y el enlace nota → envío se
 * guarda una vez. El emisor y la referencia son los de la factura tal como la aceptó la DIAN (su XML firmado), no los
 * datos fiscales de hoy. Cada falla queda en la bandeja con su código y el siguiente intento se espacia.
 */
export class EmitirNota {
  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajo<RepositoriosDeNota>,
    private readonly configuracionDian: ProveedorDeConfiguracionDian,
    private readonly accesoDian: ProveedorDeAccesoDian,
    private readonly generador: Pick<GeneradorDeDocumentoElectronico, 'generarNota'>,
    private readonly firmar: Pick<FirmarDocumentoElectronico, 'ejecutar'>,
    private readonly solicitarEnvio: Pick<SolicitarEnvioDian, 'ejecutar'>,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(contexto: ContextoEmpresa, notaId: string): Promise<void> {
    try {
      await this.emitir(contexto, notaId);
    } catch (error) {
      await this.registrarFalla(contexto, notaId, error).catch(() => undefined);
      throw error;
    }
  }

  private async registrarFalla(contexto: ContextoEmpresa, notaId: string, error: unknown): Promise<void> {
    await this.unidadDeTrabajo.ejecutar(contexto, async ({ emisiones }) => {
      const intentos = await emisiones.registrarFalla(notaId, codigoDeFalla(error));
      if (intentos > 0) await emisiones.reprogramar(notaId, siguienteIntento(this.reloj.ahora(), intentos));
    });
  }

  private async emitir(contexto: ContextoEmpresa, notaId: string): Promise<void> {
    const leido = await this.unidadDeTrabajo.ejecutar(contexto, async ({ notas, ventas, emisiones }) => {
      const nota = await notas.conId(notaId);
      if (!nota) throw notaNoEncontrada();
      if (await notas.envioDe(notaId)) {
        await emisiones.completar(notaId);
        return null;
      }
      const [guardada, factura] = await Promise.all([ventas.conId(nota.datos.ventaId), ventas.facturaDe(nota.datos.ventaId)]);
      if (!guardada) throw ventaNoEncontrada();
      if (factura?.estado !== 'aceptado') throw facturaNoAceptada();
      const referencia = {
        numero: guardada.venta.datos.numero.aTexto(),
        cufe: factura.cufe,
        fecha: MomentoDeEmision.desde(guardada.venta.datos.emitidaEn).fecha,
      };
      return { nota, documento: nota.aDocumento(factura.emisor, guardada.venta, referencia) };
    });
    if (!leido) return;
    const { nota, documento } = leido;

    const [{ configuracion, nitDelFacturador }, acceso] = await Promise.all([
      this.configuracionDian.para(contexto, 'factura'),
      this.accesoDian.para(contexto, 'factura'),
    ]);
    if (documento.emisor.identificacion.numero !== nitDelFacturador) throw facturacionNoHabilitada();
    const firmado = this.firmar.ejecutar(this.generador.generarNota(documento, configuracion), acceso.certificado);
    const { envioId } = await this.solicitarEnvio.ejecutar(contexto, {
      documento: firmado,
      numero: nota.datos.numero.aTexto(),
      nitEmisor: nitDelFacturador,
      clase: 'factura',
      tipo: TIPO_ENVIADO[nota.datos.tipo],
    });

    await this.unidadDeTrabajo.ejecutar(contexto, async ({ notas, emisiones }) => {
      await notas.registrarEmision(notaId, envioId, nota.datos.tipo);
      await emisiones.completar(notaId);
    });
  }
}
