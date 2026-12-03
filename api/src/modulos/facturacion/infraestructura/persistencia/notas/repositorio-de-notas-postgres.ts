import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';
import { DecimalExacto, Dinero } from '../../../../../compartido/dominio/index.js';
import type { Ejecutor } from '../../../../../compartido/infraestructura/persistencia/base-de-datos.js';
import type { EnvioDeLaNota, HistorialDeNotas, RepositorioDeNotas, ResumenDeNota } from '../../../aplicacion/puertos/repositorio-de-notas.js';
import type { Acreditado, NotaDeAjuste, TipoDeNota } from '../../../dominio/index.js';
import { estadoDelEnvioValido } from '../estado-del-envio-valido.js';
import { RepositorioDeEnviosPostgres } from '../repositorio-de-envios-postgres.js';
import { enviosDian } from '../tablas-envio-dian.js';
import { filasDeNota, notaDeFilas } from './nota-de-filas.js';
import { emisionesDeNota, type FilaDeLineaDeNota, lineasDeNota, notas } from './tablas-notas.js';

// Corre en la transacción de una empresa: RLS solo deja ver y escribir sus notas, así que no filtra por empresa a
// mano. empresa_id se llena con conta_sistema.empresa_actual(): no se puede escribir en otra empresa.
const EMPRESA = sql`conta_sistema.empresa_actual()`;
const TIPO_DEL_ENVIO: Record<TipoDeNota, string> = { credito: 'nota-credito', debito: 'nota-debito' };

export class RepositorioDeNotasPostgres implements RepositorioDeNotas {
  constructor(private readonly ejecutor: Ejecutor) {}

  async conId(id: string): Promise<NotaDeAjuste | null> {
    const [fila] = await this.ejecutor.select().from(notas).where(eq(notas.id, id)).limit(1);
    if (!fila) return null;
    const lineas = await this.ejecutor.select().from(lineasDeNota).where(eq(lineasDeNota.notaId, id));
    return notaDeFilas(fila, lineas);
  }

  async huellaDe(id: string): Promise<string | null> {
    const [fila] = await this.ejecutor.select({ huella: notas.huella }).from(notas).where(eq(notas.id, id)).limit(1);
    return fila?.huella ?? null;
  }

  async bloquearEmpresa(): Promise<void> {
    await this.ejecutor.execute(sql`select pg_advisory_xact_lock(hashtext('notas-de-la-empresa:' || conta_sistema.empresa_actual()::text))`);
  }

  async bloquearVenta(ventaId: string): Promise<void> {
    // La misma llave que toma el disparador de conta.notas: las notas de una venta se cuentan y se suman en fila.
    await this.ejecutor.execute(
      sql`select pg_advisory_xact_lock(hashtext('notas:' || conta_sistema.empresa_actual()::text || ':' || ${ventaId}::uuid::text))`,
    );
  }

  async acreditadoDe(ventaId: string): Promise<Map<number, Acreditado>> {
    const filas = await this.ejecutor
      .select({
        orden: lineasDeNota.ordenDeVenta,
        cantidad: sql<string>`sum(${lineasDeNota.cantidadDevuelta})::text`,
        base: sql<string>`sum(${lineasDeNota.base})::text`,
        iva: sql<string>`sum(${lineasDeNota.iva})::text`,
      })
      .from(lineasDeNota)
      .innerJoin(notas, and(eq(notas.empresaId, lineasDeNota.empresaId), eq(notas.id, lineasDeNota.notaId)))
      .where(and(eq(notas.ventaId, ventaId), eq(notas.tipo, 'credito')))
      .groupBy(lineasDeNota.ordenDeVenta);
    const acreditado = new Map<number, Acreditado>();
    for (const f of filas) {
      if (f.orden === null) continue;
      acreditado.set(f.orden, { cantidad: DecimalExacto.desde(f.cantidad), base: Dinero.de(f.base), iva: Dinero.de(f.iva) });
    }
    return acreditado;
  }

  async historialDe(ventaId: string): Promise<HistorialDeNotas> {
    const [fila] = await this.ejecutor
      .select({
        acreditado: sql<string>`coalesce(sum(${notas.total}) filter (where ${notas.tipo} = 'credito'), 0)::text`,
        debitado: sql<string>`coalesce(sum(${notas.total}) filter (where ${notas.tipo} = 'debito'), 0)::text`,
        notas: count(),
        debitos: sql<number>`(count(*) filter (where ${notas.tipo} = 'debito'))::int`,
      })
      .from(notas)
      .where(eq(notas.ventaId, ventaId));
    return {
      acreditado: Dinero.de(fila?.acreditado ?? '0'),
      debitado: Dinero.de(fila?.debitado ?? '0'),
      notas: fila?.notas ?? 0,
      debitos: fila?.debitos ?? 0,
    };
  }

  async contarDesde(fecha: Date): Promise<number> {
    const [fila] = await this.ejecutor.select({ cuantas: count() }).from(notas).where(gte(notas.emitidaEn, fecha));
    return fila?.cuantas ?? 0;
  }

  async consumirCupoDePersona(usuarioId: string, maximo: number): Promise<boolean> {
    // Un solo UPSERT atómico, como el de ventas: dos notas a la vez no pasan el cupo. El día es el de Colombia.
    const { rows } = await this.ejecutor.execute(sql`
      insert into conta_sistema.cupos_diarios as c (usuario_id, recurso, dia, usados)
      values (${usuarioId}, 'notas', (now() at time zone 'America/Bogota')::date, 1)
      on conflict (usuario_id, recurso, dia) do update set usados = c.usados + 1 where c.usados < ${maximo}
      returning c.usados`);
    return rows.length === 1;
  }

  async guardar(nota: NotaDeAjuste): Promise<boolean> {
    const filas = filasDeNota(nota);
    const insertadas = await this.ejecutor
      .insert(notas)
      .values({ ...filas.nota, empresaId: EMPRESA })
      .onConflictDoNothing({ target: [notas.empresaId, notas.id] })
      .returning({ id: notas.id });
    if (insertadas.length === 0) return false;
    await this.ejecutor.insert(lineasDeNota).values(filas.lineas.map((l) => ({ ...l, empresaId: EMPRESA })));
    return true;
  }

  async registrarEmision(notaId: string, envioId: string, tipo: TipoDeNota): Promise<void> {
    await this.ejecutor
      .insert(emisionesDeNota)
      .values({ empresaId: EMPRESA, notaId, tipo, envioId, tipoDelEnvio: TIPO_DEL_ENVIO[tipo] })
      .onConflictDoNothing();
  }

  async envioDe(notaId: string): Promise<EnvioDeLaNota | null> {
    const [fila] = await this.ejecutor
      .select({ envioId: emisionesDeNota.envioId })
      .from(emisionesDeNota)
      .where(eq(emisionesDeNota.notaId, notaId))
      .limit(1);
    if (!fila) return null;
    const envio = await new RepositorioDeEnviosPostgres(this.ejecutor).buscar(fila.envioId);
    if (!envio) throw new Error(`La nota ${notaId} apunta a un envío que no existe`);
    const { estado, respuesta, fallasSeguidas } = envio.instantanea();
    return { envioId: fila.envioId, estado, respuesta, fallasSeguidas };
  }

  async deVenta(ventaId: string): Promise<ResumenDeNota[]> {
    const filas = await this.ejecutor
      .select({ nota: notas, estado: enviosDian.estado })
      .from(notas)
      .leftJoin(emisionesDeNota, and(eq(emisionesDeNota.empresaId, notas.empresaId), eq(emisionesDeNota.notaId, notas.id)))
      .leftJoin(enviosDian, eq(enviosDian.id, emisionesDeNota.envioId))
      .where(eq(notas.ventaId, ventaId))
      .orderBy(asc(notas.emitidaEn), asc(notas.consecutivo));
    if (filas.length === 0) return [];
    const lineas = await this.ejecutor
      .select()
      .from(lineasDeNota)
      .where(inArray(lineasDeNota.notaId, filas.map((f) => f.nota.id)));
    const porNota = new Map<string, FilaDeLineaDeNota[]>();
    for (const l of lineas) porNota.set(l.notaId, [...(porNota.get(l.notaId) ?? []), l]);
    return filas.map((f) => ({
      nota: notaDeFilas(f.nota, porNota.get(f.nota.id) ?? []),
      estadoDelEnvio: f.estado === null ? null : estadoDelEnvioValido(f.estado),
    }));
  }
}
