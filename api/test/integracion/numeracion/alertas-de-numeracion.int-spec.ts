import pg from 'pg';
import { saldoDelRango } from '../../../src/modulos/facturacion/dominio/index.js';
import { AlertasDeNumeracionPostgres } from '../../../src/modulos/facturacion/infraestructura/persistencia/numeracion/alertas-de-numeracion-postgres.js';
import { BaseDeDatos } from '../../../src/compartido/infraestructura/persistencia/base-de-datos.js';
import { borrarEmpresaDePrueba, comoEmpresa, conexionDelDueno, hayBase, hayDueno, nuevoId, url } from '../aislamiento/base-de-pruebas.js';

// HU-06.07 (ADR-0021): las alertas de rango las calcula y escribe solo la base. conta_api las pide por funciones.

interface Rango {
  desde?: number;
  hasta?: number;
  siguiente?: number;
  vigenteDesde?: string;
  vigenteHasta?: string;
  clase?: 'factura' | 'pos';
}

describe.skipIf(!hayBase || !hayDueno)('alertas de numeración (integración)', { timeout: 30_000 }, () => {
  let dueno: pg.Client;
  let api: pg.Client;
  let baseDeDatos: BaseDeDatos;
  let alertas: AlertasDeNumeracionPostgres;
  const empresas: string[] = [];

  async function empresaNueva(): Promise<string> {
    const id = nuevoId();
    empresas.push(id);
    await dueno.query('INSERT INTO conta.empresas (id, razon_social) VALUES ($1, $2)', [id, `Empresa ${id}`]);
    return id;
  }

  async function resolucion(empresaId: string, r: Rango = {}): Promise<string> {
    const id = nuevoId();
    const desde = r.desde ?? 1;
    await dueno.query(
      `INSERT INTO conta.resoluciones_de_numeracion (empresa_id, id, numero, prefijo, desde, hasta, vigente_desde, vigente_hasta, siguiente, clase)
       VALUES ($1, $2, '18760000001', $3, $4, $5, $6, $7, $8, $9)`,
      [empresaId, id, `P${String(empresas.length)}${String(Math.floor(Math.random() * 99))}`.slice(0, 4), desde, r.hasta ?? 1000,
        r.vigenteDesde ?? '2019-01-01', r.vigenteHasta ?? '2030-12-31', r.siguiente ?? desde, r.clase ?? 'factura'],
    );
    return id;
  }

  /** Deja la resolución sin números. La base solo lo permite vendiendo; aquí el dueño apaga sus disparadores un momento. */
  async function agotar(empresaId: string, id: string): Promise<void> {
    await dueno.query('BEGIN');
    try {
      await dueno.query('ALTER TABLE conta.resoluciones_de_numeracion DISABLE TRIGGER USER');
      await dueno.query('UPDATE conta.resoluciones_de_numeracion SET siguiente = hasta + 1 WHERE empresa_id = $1 AND id = $2', [empresaId, id]);
      await dueno.query('ALTER TABLE conta.resoluciones_de_numeracion ENABLE TRIGGER USER');
      await dueno.query('COMMIT');
    } catch (error) {
      await dueno.query('ROLLBACK');
      throw error;
    }
  }

  const nivelesDe = async (empresaId: string) =>
    (
      await dueno.query<{ resolucion_id: string; nivel: string }>(
        'SELECT resolucion_id, nivel FROM conta.alertas_de_numeracion WHERE empresa_id = $1 ORDER BY nivel',
        [empresaId],
      )
    ).rows;

  beforeAll(async () => {
    dueno = await conexionDelDueno();
    api = new pg.Client({ connectionString: url });
    await api.connect();
    baseDeDatos = new BaseDeDatos(process.env, 2);
    alertas = new AlertasDeNumeracionPostgres(baseDeDatos);
  });

  // Borrar cada empresa son unas 30 sentencias; contra Neon desde Actions pasan de los 10 s por defecto de los hooks.
  afterAll(async () => {
    for (const id of empresas) await borrarEmpresaDePrueba(dueno, id);
    await dueno?.end();
    await api?.end();
    await baseDeDatos?.cerrar();
  }, 180_000);

  it('el dominio y la base dicen lo mismo en los bordes (umbrales en dos lugares a propósito)', async () => {
    const hoy = '2026-12-05';
    const casos: [number, number, number, string][] = [
      [1, 1000, 901, '2027-12-31'], [1, 1000, 902, '2027-12-31'], [1, 50, 31, '2027-12-31'], [1, 50, 32, '2027-12-31'],
      [1, 100, 101, '2027-12-31'], [1, 1000, 1, '2027-01-04'], [1, 1000, 1, '2027-01-05'], [1, 1000, 1, hoy],
      [1, 1000, 1, '2026-12-04'], [1, 10, 11, '2026-01-01'], [5, 5, 5, '2027-12-31'],
      [1, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 900719925474098, '2027-12-31'],
      [1, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 900719925474099, '2027-12-31'],
    ];
    for (const [desde, hasta, siguiente, vigenteHasta] of casos) {
      const { rows } = await api.query<{ niveles: string[] }>(
        'SELECT conta_sistema.niveles_de_la_resolucion($1, $2, $3, $4, $5) AS niveles',
        [desde, hasta, siguiente, vigenteHasta, hoy],
      );
      expect(rows[0]?.niveles, `${desde}-${hasta} siguiente ${siguiente} hasta ${vigenteHasta}`).toEqual([
        ...saldoDelRango({ desde, hasta, siguiente, vigenteHasta }, hoy).niveles,
      ]);
    }
  });

  it('levanta la alerta de la resolución en uso una sola vez; las viejas ya reemplazadas no alertan', async () => {
    const empresaId = await empresaNueva();
    const vieja = await resolucion(empresaId, { hasta: 100, siguiente: 100, vigenteDesde: '2019-01-01' });
    await agotar(empresaId, vieja);
    const enUso = await resolucion(empresaId, { desde: 101, hasta: 1100, siguiente: 1050, vigenteDesde: '2020-01-01' });
    expect(await alertas.levantar(200)).toBeGreaterThanOrEqual(1);
    expect(await nivelesDe(empresaId)).toEqual([{ resolucion_id: enUso, nivel: 'por-agotarse' }]);
    await alertas.levantar(200);
    expect(await nivelesDe(empresaId)).toHaveLength(1);
    expect((await nivelesDe(empresaId)).some((a) => a.resolucion_id === vieja)).toBe(false);
  });

  it('si ninguna sirve hoy, alerta la última: agotada o vencida', async () => {
    const empresaId = await empresaNueva();
    const agotada = await resolucion(empresaId, { hasta: 100, siguiente: 100 });
    await agotar(empresaId, agotada);
    const pos = await resolucion(empresaId, { clase: 'pos', vigenteHasta: '2020-12-31' });
    await alertas.levantar(200);
    expect(await nivelesDe(empresaId)).toEqual([
      { resolucion_id: agotada, nivel: 'agotada' },
      { resolucion_id: pos, nivel: 'vencida' },
    ]);
  });

  it('conta_api no escribe la tabla: ni inventa, ni cambia, ni borra alertas', async () => {
    const empresaId = await empresaNueva();
    const id = await resolucion(empresaId, { hasta: 100, siguiente: 99 });
    await api.query('BEGIN');
    try {
      await comoEmpresa(api, empresaId);
      await expect(
        api.query(`INSERT INTO conta.alertas_de_numeracion (empresa_id, resolucion_id, nivel, disponibles) VALUES ($1, $2, 'agotada', 0)`, [empresaId, id]),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await api.query('ROLLBACK');
    }
    await alertas.levantar(200);
    for (const sentencia of ['UPDATE conta.alertas_de_numeracion SET avisada_en = now()', 'DELETE FROM conta.alertas_de_numeracion']) {
      await api.query('BEGIN');
      try {
        await comoEmpresa(api, empresaId);
        await expect(api.query(sentencia)).rejects.toMatchObject({ code: '42501' });
      } finally {
        await api.query('ROLLBACK');
      }
    }
  });

  it('el disparador no deja ni al dueño guardar una alerta falsa', async () => {
    const empresaId = await empresaNueva();
    const id = await resolucion(empresaId);
    await expect(
      dueno.query(`INSERT INTO conta.alertas_de_numeracion (empresa_id, resolucion_id, nivel, disponibles) VALUES ($1, $2, 'agotada', 0)`, [empresaId, id]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('el aviso: apartar, cerrar como avisada y no volver a tomarla; si falla, espera con un intento más', async () => {
    const empresaId = await empresaNueva();
    const id = await resolucion(empresaId, { hasta: 100, siguiente: 95, vigenteHasta: '2030-12-31' });
    await alertas.levantar(200);
    const propias = (await alertas.reservarAvisos(50)).filter((a) => a.empresaId === empresaId);
    expect(propias).toEqual([
      expect.objectContaining({ resolucionId: id, nivel: 'por-agotarse', clase: 'factura', disponibles: 6, vigenteHasta: '2030-12-31' }),
    ]);
    // Apartada: otro procesador no la toma.
    expect((await alertas.reservarAvisos(50)).some((a) => a.empresaId === empresaId)).toBe(false);
    expect(await alertas.cerrarAvisos(propias, false)).toBe(1);
    const [fila] = (
      await dueno.query<{ intentos: number; espera: boolean }>(
        `SELECT intentos_de_aviso AS intentos, proximo_aviso_en > now() + interval '4 minutes' AS espera
           FROM conta.alertas_de_numeracion WHERE empresa_id = $1`,
        [empresaId],
      )
    ).rows;
    expect(fila).toEqual({ intentos: 1, espera: true });
    // Ya no está apartada: cerrarla otra vez no hace nada.
    expect(await alertas.cerrarAvisos(propias, true)).toBe(0);
    await dueno.query(`UPDATE conta.alertas_de_numeracion SET proximo_aviso_en = now() WHERE empresa_id = $1`, [empresaId]);
    const otraVez = (await alertas.reservarAvisos(50)).filter((a) => a.empresaId === empresaId);
    expect(await alertas.cerrarAvisos(otraVez, true)).toBe(1);
    const [avisada] = (await dueno.query<{ avisada: boolean }>('SELECT avisada_en IS NOT NULL AS avisada FROM conta.alertas_de_numeracion WHERE empresa_id = $1', [empresaId])).rows;
    expect(avisada?.avisada).toBe(true);
    await dueno.query(`UPDATE conta.alertas_de_numeracion SET proximo_aviso_en = now() WHERE empresa_id = $1`, [empresaId]).catch(() => undefined);
    expect((await alertas.reservarAvisos(50)).some((a) => a.empresaId === empresaId)).toBe(false);
  });

  it('cerrar con listas mal formadas se rechaza', async () => {
    await expect(api.query(`SELECT conta_sistema.cerrar_avisos_de_numeracion(ARRAY[gen_random_uuid()], '{}'::uuid[], '{}'::text[], true)`)).rejects.toMatchObject({
      code: '22023',
    });
  });

  it('soporte ve las recientes y cuáles ya resolvió la empresa con otra resolución', async () => {
    const empresaId = await empresaNueva();
    const id = await resolucion(empresaId, { hasta: 100, siguiente: 99 });
    await alertas.levantar(200);
    const antes = (await alertas.recientes(200)).find((a) => a.resolucionId === id);
    expect(antes).toMatchObject({ empresaId, nivel: 'por-agotarse', resuelta: false, avisadaEn: null });
    await resolucion(empresaId, { desde: 101, hasta: 1100, siguiente: 101 });
    expect((await alertas.recientes(200)).find((a) => a.resolucionId === id)?.resuelta).toBe(true);
  });

  it('M2: una vigencia infinita o fuera del siglo no se puede guardar, ni siquiera el dueño', async () => {
    const empresaId = await empresaNueva();
    for (const vigenteHasta of ['infinity', '2100-01-01', '1999-12-31']) {
      await expect(resolucion(empresaId, { vigenteHasta })).rejects.toMatchObject({ code: '23514' });
    }
  });

  it('M1: las graves primero, 4 alertas nuevas por empresa al día y 2 por empresa en cada correo', async () => {
    const ruidosa = await empresaNueva();
    const factura = await resolucion(ruidosa, { hasta: 100, siguiente: 95, vigenteHasta: '2026-12-20' });
    const pos = await resolucion(ruidosa, { clase: 'pos', hasta: 100, siguiente: 100, vigenteHasta: '2020-12-31' });
    await agotar(ruidosa, pos);
    await alertas.levantar(200);
    const primeras = await nivelesDe(ruidosa);
    expect(primeras).toHaveLength(4);
    expect(primeras.filter((a) => a.resolucion_id === factura).map((a) => a.nivel)).toEqual(['por-agotarse', 'por-vencer']);
    // Otra resolución diminuta el mismo día ya no levanta nada: la empresa gastó su cupo.
    await resolucion(ruidosa, { desde: 101, hasta: 105, siguiente: 101, vigenteDesde: '2026-01-01', vigenteHasta: '2026-12-20' });
    await alertas.levantar(200);
    expect(await nivelesDe(ruidosa)).toHaveLength(4);
    const tomadas = (await alertas.reservarAvisos(50)).filter((a) => a.empresaId === ruidosa);
    expect(tomadas.map((a) => a.nivel).sort()).toEqual(['agotada', 'vencida']);
    await alertas.cerrarAvisos(tomadas, true);
  });

  it('B1: si la vigente venció y la otra empieza en 2099, soporte recibe «vencida» y la alerta no queda resuelta', async () => {
    const empresaId = await empresaNueva();
    const vencida = await resolucion(empresaId, { vigenteDesde: '2019-01-01', vigenteHasta: '2026-11-30' });
    await resolucion(empresaId, { desde: 2001, hasta: 3000, siguiente: 2001, vigenteDesde: '2099-01-01', vigenteHasta: '2099-12-31' });
    await alertas.levantar(200);
    expect(await nivelesDe(empresaId)).toEqual([{ resolucion_id: vencida, nivel: 'vencida' }]);
    expect((await alertas.recientes(200)).find((a) => a.resolucionId === vencida)?.resuelta).toBe(false);
  });
});
