-- HU-06.07 Numeración y alertas de rango (ADR-0021). Corre como conta_app.
-- Una resolución de numeración se acaba por números (quedan menos del 10 % o menos de 20) o por fecha (vence en 30
-- días o menos). El dueño lo ve calculado al momento (GET /numeracion); soporte recibe una alerta guardada aquí.
-- conta_api no escribe esta tabla: no tiene INSERT ni UPDATE. Solo la mueve por tres funciones que recalculan la
-- verdad en la base, así que con su credencial no se puede inventar una alerta ni moverle las horas. Las cifras son
-- las del dominio (umbrales-de-numeracion.ts); la prueba de integración compara las dos.

-- Hoy en Colombia: la vigencia de una resolución es una fecha del calendario colombiano.
CREATE FUNCTION conta_sistema.hoy_en_colombia() RETURNS date
  LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT (now() AT TIME ZONE 'America/Bogota')::date
$$;
--> statement-breakpoint
-- Lo que le pasa a una resolución, del más grave al menos grave (el mismo orden que nivel-de-la-resolucion.ts).
CREATE FUNCTION conta_sistema.niveles_de_la_resolucion(p_desde bigint, p_hasta bigint, p_siguiente bigint,
                                                       p_vigente_hasta date, p_hoy date) RETURNS text[]
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  WITH s AS (
    SELECT greatest(0, least(p_hasta - p_desde + 1, p_hasta - p_siguiente + 1))::numeric AS disponibles,
           (p_hasta - p_desde + 1)::numeric AS total,
           p_vigente_hasta - p_hoy AS dias
  )
  SELECT array_remove(ARRAY[
           CASE WHEN dias < 0 THEN 'vencida' END,
           CASE WHEN disponibles = 0 THEN 'agotada' END,
           CASE WHEN disponibles > 0 AND (disponibles * 100 < total * 10 OR disponibles < 20) THEN 'por-agotarse' END,
           CASE WHEN dias BETWEEN 0 AND 30 THEN 'por-vencer' END
         ], NULL)
    FROM s
$$;
--> statement-breakpoint

CREATE TABLE conta.alertas_de_numeracion (
  empresa_id uuid NOT NULL REFERENCES conta.empresas (id),
  resolucion_id uuid NOT NULL,
  nivel text NOT NULL CHECK (nivel IN ('por-agotarse', 'por-vencer', 'agotada', 'vencida')),
  -- Cómo estaba la resolución cuando se levantó: lo que dice el aviso a soporte.
  disponibles bigint NOT NULL CHECK (disponibles >= 0),
  creada_en timestamptz NOT NULL DEFAULT now(),
  avisada_en timestamptz,
  intentos_de_aviso integer NOT NULL DEFAULT 0 CHECK (intentos_de_aviso BETWEEN 0 AND 100),
  proximo_aviso_en timestamptz NOT NULL DEFAULT now(),
  -- Mientras un procesador manda el aviso, nadie más lo toma; solo ese procesador lo cierra.
  apartada_hasta timestamptz,
  PRIMARY KEY (empresa_id, resolucion_id, nivel),
  FOREIGN KEY (empresa_id, resolucion_id) REFERENCES conta.resoluciones_de_numeracion (empresa_id, id)
);
--> statement-breakpoint
CREATE INDEX alertas_de_numeracion_por_avisar ON conta.alertas_de_numeracion (proximo_aviso_en)
  WHERE avisada_en IS NULL;
--> statement-breakpoint
ALTER TABLE conta.alertas_de_numeracion ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.alertas_de_numeracion FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY alertas_de_numeracion_de_la_empresa_actual ON conta.alertas_de_numeracion
  FOR SELECT TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT ON conta.alertas_de_numeracion TO conta_api;
--> statement-breakpoint
-- Defensa en profundidad si algún día alguien concede escritura: una alerta solo nace cierta y con las horas de la
-- base, y su aviso solo se cierra una vez.
CREATE FUNCTION conta_sistema.alerta_de_numeracion_cierta() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_res conta.resoluciones_de_numeracion%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM conta.resoluciones_de_numeracion WHERE empresa_id = NEW.empresa_id AND id = NEW.resolucion_id;
  IF NOT FOUND OR NOT (NEW.nivel = ANY (conta_sistema.niveles_de_la_resolucion(
       v_res.desde, v_res.hasta, v_res.siguiente, v_res.vigente_hasta, conta_sistema.hoy_en_colombia()))) THEN
    RAISE EXCEPTION 'La alerta de numeración no corresponde a la resolución' USING ERRCODE = 'check_violation';
  END IF;
  NEW.disponibles := greatest(0, least(v_res.hasta - v_res.desde + 1, v_res.hasta - v_res.siguiente + 1));
  NEW.creada_en := now();
  NEW.avisada_en := NULL;
  NEW.intentos_de_aviso := 0;
  NEW.proximo_aviso_en := now();
  NEW.apartada_hasta := NULL;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER alerta_de_numeracion_cierta BEFORE INSERT ON conta.alertas_de_numeracion
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.alerta_de_numeracion_cierta();
--> statement-breakpoint
CREATE FUNCTION conta_sistema.aviso_de_numeracion_coherente() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.avisada_en IS NOT NULL THEN
    RAISE EXCEPTION 'La alerta de numeración ya se avisó' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.empresa_id, NEW.resolucion_id, NEW.nivel, NEW.disponibles, NEW.creada_en)
     IS DISTINCT FROM (OLD.empresa_id, OLD.resolucion_id, OLD.nivel, OLD.disponibles, OLD.creada_en) THEN
    RAISE EXCEPTION 'Una alerta de numeración no cambia' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.avisada_en IS NOT NULL THEN
    NEW.avisada_en := now();
  END IF;
  IF NEW.proximo_aviso_en > now() + interval '7 hours' OR NEW.apartada_hasta > now() + interval '10 minutes' THEN
    RAISE EXCEPTION 'El siguiente aviso no se aplaza más de 7 horas' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER aviso_de_numeracion_coherente BEFORE UPDATE ON conta.alertas_de_numeracion
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.aviso_de_numeracion_coherente();
--> statement-breakpoint

-- La resolución que importa de cada empresa y clase: la que toma hoy la venta (como numeracion-postgres.ts) y, si
-- ninguna sirve hoy, la de vigencia más larga. Las viejas, ya reemplazadas, no alertan.
CREATE FUNCTION conta_sistema.resoluciones_que_importan(p_hoy date)
  RETURNS TABLE (empresa_id uuid, resolucion_id uuid)
  LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT DISTINCT ON (r.empresa_id, r.clase) r.empresa_id, r.id
    FROM conta.resoluciones_de_numeracion r
   ORDER BY r.empresa_id, r.clase,
            (r.vigente_desde <= p_hoy AND r.vigente_hasta >= p_hoy AND r.siguiente <= r.hasta) DESC,
            CASE WHEN r.vigente_desde <= p_hoy AND r.vigente_hasta >= p_hoy AND r.siguiente <= r.hasta
                 THEN r.vigente_desde ELSE r.vigente_hasta END DESC,
            r.creada_en DESC
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.resoluciones_que_importan(date) FROM PUBLIC;
--> statement-breakpoint
-- El detector: levanta las alertas que falten, de todas las empresas, y dice cuántas son nuevas. Solo inserta lo que
-- la base calcula (y el disparador vuelve a comprobar); una por resolución y nivel, para siempre.
CREATE FUNCTION conta_sistema.levantar_alertas_de_numeracion(p_limite integer) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_hoy date := conta_sistema.hoy_en_colombia();
  v_nuevas integer;
BEGIN
  INSERT INTO conta.alertas_de_numeracion (empresa_id, resolucion_id, nivel, disponibles)
  SELECT r.empresa_id, r.id, n.nivel, 0
    FROM conta_sistema.resoluciones_que_importan(v_hoy) q
    JOIN conta.resoluciones_de_numeracion r ON r.empresa_id = q.empresa_id AND r.id = q.resolucion_id
   CROSS JOIN LATERAL unnest(conta_sistema.niveles_de_la_resolucion(r.desde, r.hasta, r.siguiente, r.vigente_hasta, v_hoy)) AS n(nivel)
   WHERE NOT EXISTS (SELECT 1 FROM conta.alertas_de_numeracion a
                      WHERE a.empresa_id = r.empresa_id AND a.resolucion_id = r.id AND a.nivel = n.nivel)
   LIMIT least(greatest(p_limite, 0), 200)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_nuevas = ROW_COUNT;
  RETURN v_nuevas;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.levantar_alertas_de_numeracion(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.levantar_alertas_de_numeracion(integer) TO conta_api;
--> statement-breakpoint
-- Toma hasta 50 alertas cuyo aviso ya toca y las aparta 5 minutos: dos procesadores a la vez no las avisan dos veces.
-- Devuelve lo que lleva el correo a soporte: ids, clase, prefijo y números, nunca datos del negocio.
CREATE FUNCTION conta_sistema.reservar_avisos_de_numeracion(p_limite integer)
  RETURNS TABLE (empresa_id uuid, resolucion_id uuid, nivel text, clase text, prefijo text, numero text,
                 disponibles bigint, vigente_hasta date, intentos_de_aviso integer)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH tomadas AS (
    SELECT a.empresa_id, a.resolucion_id, a.nivel FROM conta.alertas_de_numeracion a
     WHERE a.avisada_en IS NULL AND a.proximo_aviso_en <= now() AND (a.apartada_hasta IS NULL OR a.apartada_hasta <= now())
     ORDER BY a.proximo_aviso_en
     LIMIT least(greatest(p_limite, 0), 50)
     FOR UPDATE SKIP LOCKED
  ), apartadas AS (
    UPDATE conta.alertas_de_numeracion a SET apartada_hasta = now() + interval '5 minutes'
      FROM tomadas t
     WHERE a.empresa_id = t.empresa_id AND a.resolucion_id = t.resolucion_id AND a.nivel = t.nivel
    RETURNING a.empresa_id, a.resolucion_id, a.nivel, a.disponibles, a.intentos_de_aviso
  )
  SELECT p.empresa_id, p.resolucion_id, p.nivel, r.clase, r.prefijo, r.numero, p.disponibles, r.vigente_hasta,
         p.intentos_de_aviso
    FROM apartadas p
    JOIN conta.resoluciones_de_numeracion r ON r.empresa_id = p.empresa_id AND r.id = p.resolucion_id
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.reservar_avisos_de_numeracion(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.reservar_avisos_de_numeracion(integer) TO conta_api;
--> statement-breakpoint
-- Cierra el aviso de alertas apartadas: avisadas si el correo salió; si no, un intento más y espera exponencial
-- (5 min, 10, 20... hasta 6 h). Solo toca las que siguen apartadas y sin avisar. Devuelve cuántas cerró.
CREATE FUNCTION conta_sistema.cerrar_avisos_de_numeracion(p_empresas uuid[], p_resoluciones uuid[], p_niveles text[],
                                                          p_salio boolean) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_cerradas integer;
BEGIN
  IF cardinality(p_empresas) > 50 OR cardinality(p_empresas) IS DISTINCT FROM cardinality(p_resoluciones)
     OR cardinality(p_empresas) IS DISTINCT FROM cardinality(p_niveles) THEN
    RAISE EXCEPTION 'Avisos de numeración mal formados' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE conta.alertas_de_numeracion a
     SET avisada_en = CASE WHEN p_salio THEN now() END,
         intentos_de_aviso = CASE WHEN p_salio THEN a.intentos_de_aviso ELSE least(a.intentos_de_aviso + 1, 100) END,
         proximo_aviso_en = CASE WHEN p_salio THEN a.proximo_aviso_en
                                 ELSE now() + least(interval '5 minutes' * power(2, least(a.intentos_de_aviso, 10)), interval '6 hours') END,
         apartada_hasta = NULL
    FROM unnest(p_empresas, p_resoluciones, p_niveles) AS x(empresa_id, resolucion_id, nivel)
   WHERE a.empresa_id = x.empresa_id AND a.resolucion_id = x.resolucion_id AND a.nivel = x.nivel
     AND a.avisada_en IS NULL AND a.apartada_hasta > now();
  GET DIAGNOSTICS v_cerradas = ROW_COUNT;
  RETURN v_cerradas;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.cerrar_avisos_de_numeracion(uuid[], uuid[], text[], boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.cerrar_avisos_de_numeracion(uuid[], uuid[], text[], boolean) TO conta_api;
--> statement-breakpoint
-- Las alertas recientes para el endpoint interno de soporte, avisadas o no (así se nota un aviso que nunca llegó).
-- «resuelta»: la empresa ya cargó otra resolución de la misma clase, con números y sin vencer, después de la alerta.
CREATE FUNCTION conta_sistema.alertas_de_numeracion_recientes(p_limite integer)
  RETURNS TABLE (empresa_id uuid, resolucion_id uuid, nivel text, clase text, prefijo text, disponibles bigint,
                 vigente_hasta date, creada_en timestamptz, avisada_en timestamptz, resuelta boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.empresa_id, a.resolucion_id, a.nivel, r.clase, r.prefijo, a.disponibles, r.vigente_hasta, a.creada_en,
         a.avisada_en,
         EXISTS (SELECT 1 FROM conta.resoluciones_de_numeracion o
                  WHERE o.empresa_id = a.empresa_id AND o.clase = r.clase AND o.id <> r.id
                    AND o.creada_en > a.creada_en AND o.siguiente <= o.hasta
                    AND o.vigente_hasta >= conta_sistema.hoy_en_colombia())
    FROM conta.alertas_de_numeracion a
    JOIN conta.resoluciones_de_numeracion r ON r.empresa_id = a.empresa_id AND r.id = a.resolucion_id
   ORDER BY a.creada_en DESC
   LIMIT least(greatest(p_limite, 0), 200)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.alertas_de_numeracion_recientes(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.alertas_de_numeracion_recientes(integer) TO conta_api;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.niveles_de_la_resolucion(bigint, bigint, bigint, date, date) FROM PUBLIC;
--> statement-breakpoint
-- La prueba de integración compara esta función con el dominio; no da acceso a datos.
GRANT EXECUTE ON FUNCTION conta_sistema.niveles_de_la_resolucion(bigint, bigint, bigint, date, date) TO conta_api;
