-- HU-06.04 Cola de envío y reintentos (ADR-0019). Corre como conta_app.
-- 1. Cierra el hueco que dejó 0002: conta_api podía poner cualquier estado en conta.envios_dian. Ahora la base
--    sostiene la máquina de estados del dominio aunque la API falle:
--      * un envío nace pendiente, sin intentos ni respuesta, y su hora de creación la pone la base;
--      * aceptado, rechazado y fallido son finales: no cambian más;
--      * no se vuelve a pendiente, los contadores no bajan y el ZipKey no cambia una vez puesto;
--      * aceptado exige respuesta válida con código 00 y ZipKey; rechazado exige respuesta;
--      * aceptado y rechazado exigen, al confirmar, el intento que lo dice con el mismo número;
--      * fallido solo llega cuando se agotó el tiempo de reintentos (7 días; se deja margen de un día).
-- 2. Alertas de contingencia: una por envío y nivel, con RLS, que el procesador levanta cuando el documento se acerca
--    al plazo legal (48 horas) o lo pasa sin llegar a la DIAN. Las lee el aviso a soporte y el endpoint interno.

-- 1. Envíos: nacimiento y transiciones.
CREATE FUNCTION conta_sistema.envio_nace_pendiente() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.estado <> 'pendiente' OR NEW.intentos <> 0 OR NEW.fallas_seguidas <> 0 OR NEW.consultas <> 0
     OR NEW.zip_key IS NOT NULL OR NEW.respuesta_valida IS NOT NULL THEN
    RAISE EXCEPTION 'Un envío nace pendiente, sin intentos ni respuesta' USING ERRCODE = 'check_violation';
  END IF;
  NEW.creado_en := date_trunc('milliseconds', now());
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER envio_nace_pendiente BEFORE INSERT ON conta.envios_dian
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.envio_nace_pendiente();
--> statement-breakpoint
CREATE FUNCTION conta_sistema.transicion_del_envio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado IN ('aceptado', 'rechazado', 'fallido') THEN
    RAISE EXCEPTION 'El envío ya terminó (%)', OLD.estado USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.intentos < OLD.intentos OR NEW.consultas < OLD.consultas THEN
    RAISE EXCEPTION 'Los intentos de un envío no bajan' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.zip_key IS NOT NULL AND NEW.zip_key IS DISTINCT FROM OLD.zip_key THEN
    RAISE EXCEPTION 'El ZipKey de un envío no cambia' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado = 'pendiente' AND OLD.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Un envío no vuelve a pendiente' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado = 'en-validacion' AND NEW.zip_key IS NULL THEN
    RAISE EXCEPTION 'En validación exige ZipKey' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado = 'aceptado' AND (NEW.respuesta_valida IS NOT TRUE OR NEW.respuesta_codigo IS DISTINCT FROM '00'
                                  OR NEW.zip_key IS NULL OR NEW.intentos <= OLD.intentos) THEN
    RAISE EXCEPTION 'Aceptado exige una respuesta válida de la DIAN' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado = 'rechazado' AND (NEW.respuesta_valida IS NULL OR NEW.intentos <= OLD.intentos) THEN
    RAISE EXCEPTION 'Rechazado exige una respuesta de la DIAN' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado = 'fallido' AND OLD.creado_en > now() - interval '6 days' THEN
    RAISE EXCEPTION 'Fallido solo tras agotar el tiempo de reintentos' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER transicion_del_envio BEFORE UPDATE ON conta.envios_dian
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.transicion_del_envio();
--> statement-breakpoint
-- Al confirmar: el resultado final está respaldado por el último intento registrado (solo inserción).
CREATE FUNCTION conta_sistema.final_con_su_intento() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_actual conta.envios_dian%ROWTYPE;
BEGIN
  SELECT * INTO v_actual FROM conta.envios_dian WHERE empresa_id = NEW.empresa_id AND id = NEW.id;
  IF v_actual.estado IN ('aceptado', 'rechazado') AND NOT EXISTS (
       SELECT 1 FROM conta.intentos_envio_dian i
        WHERE i.empresa_id = v_actual.empresa_id AND i.envio_id = v_actual.id
          AND i.numero = v_actual.intentos AND i.resultado = v_actual.estado) THEN
    RAISE EXCEPTION 'El envío % no tiene el intento que respalda su resultado', v_actual.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER final_con_su_intento AFTER UPDATE OF estado ON conta.envios_dian
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.estado IN ('aceptado', 'rechazado') AND OLD.estado IS DISTINCT FROM NEW.estado)
  EXECUTE FUNCTION conta_sistema.final_con_su_intento();
--> statement-breakpoint

-- 2. Alertas de contingencia.
CREATE TABLE conta.alertas_de_contingencia (
  empresa_id uuid NOT NULL REFERENCES conta.empresas (id),
  envio_id uuid NOT NULL,
  nivel text NOT NULL CHECK (nivel IN ('por-vencer', 'vencido')),
  vence_en timestamptz NOT NULL,
  creada_en timestamptz NOT NULL DEFAULT now(),
  -- Aviso a soporte por correo, con reintentos: se toma cuando proximo_aviso_en vence y avisada_en es NULL.
  avisada_en timestamptz,
  intentos_de_aviso integer NOT NULL DEFAULT 0 CHECK (intentos_de_aviso BETWEEN 0 AND 100),
  proximo_aviso_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, envio_id, nivel),
  FOREIGN KEY (empresa_id, envio_id) REFERENCES conta.envios_dian (empresa_id, id)
);
--> statement-breakpoint
CREATE INDEX alertas_de_contingencia_por_avisar ON conta.alertas_de_contingencia (proximo_aviso_en)
  WHERE avisada_en IS NULL;
--> statement-breakpoint
ALTER TABLE conta.alertas_de_contingencia ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.alertas_de_contingencia FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY alertas_de_contingencia_de_la_empresa_actual ON conta.alertas_de_contingencia
  TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual())
  WITH CHECK (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT, INSERT ON conta.alertas_de_contingencia TO conta_api;
--> statement-breakpoint
GRANT UPDATE (avisada_en, intentos_de_aviso, proximo_aviso_en) ON conta.alertas_de_contingencia TO conta_api;
--> statement-breakpoint
-- Una alerta solo se levanta cuando es cierta: el envío sigue sin respuesta final y el reloj de la base ya llegó
-- al nivel. El plazo (48 h) y el aviso (24 h antes) son los del dominio (plazo-de-contingencia.ts).
CREATE FUNCTION conta_sistema.alerta_cierta() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_envio conta.envios_dian%ROWTYPE;
BEGIN
  SELECT * INTO v_envio FROM conta.envios_dian WHERE empresa_id = NEW.empresa_id AND id = NEW.envio_id;
  IF NOT FOUND OR v_envio.estado IN ('aceptado', 'rechazado') THEN
    RAISE EXCEPTION 'Solo un envío sin respuesta final tiene alerta' USING ERRCODE = 'check_violation';
  END IF;
  -- El vencimiento lo calcula la base desde la creación del envío: nadie lo corre.
  NEW.vence_en := v_envio.creado_en + interval '48 hours';
  IF (NEW.nivel = 'por-vencer' AND now() < NEW.vence_en - interval '24 hours')
     OR (NEW.nivel = 'vencido' AND now() < NEW.vence_en) THEN
    RAISE EXCEPTION 'La alerta no corresponde al plazo del envío' USING ERRCODE = 'check_violation';
  END IF;
  NEW.creada_en := now();
  NEW.avisada_en := NULL;
  NEW.intentos_de_aviso := 0;
  NEW.proximo_aviso_en := now();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER alerta_cierta BEFORE INSERT ON conta.alertas_de_contingencia
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.alerta_cierta();
--> statement-breakpoint
CREATE FUNCTION conta_sistema.aviso_de_alerta_coherente() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.avisada_en IS NOT NULL THEN
    RAISE EXCEPTION 'La alerta ya se avisó' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.intentos_de_aviso < OLD.intentos_de_aviso THEN
    RAISE EXCEPTION 'Los intentos de aviso no bajan' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER aviso_de_alerta_coherente BEFORE UPDATE ON conta.alertas_de_contingencia
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.aviso_de_alerta_coherente();
--> statement-breakpoint
-- Las alertas por avisar de todas las empresas: solo ids. Cada una se avisa en la transacción de su empresa.
CREATE FUNCTION conta_sistema.alertas_por_avisar(p_limite integer)
  RETURNS TABLE (empresa_id uuid, envio_id uuid, nivel text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.empresa_id, a.envio_id, a.nivel FROM conta.alertas_de_contingencia a
   WHERE a.avisada_en IS NULL AND a.proximo_aviso_en <= now()
   ORDER BY a.proximo_aviso_en
   LIMIT least(greatest(p_limite, 0), 50)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.alertas_por_avisar(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.alertas_por_avisar(integer) TO conta_api;
--> statement-breakpoint
-- Las alertas recientes de todas las empresas para el endpoint interno: ids, nivel y horas, sin datos de negocio.
CREATE FUNCTION conta_sistema.alertas_recientes(p_limite integer)
  RETURNS TABLE (empresa_id uuid, envio_id uuid, nivel text, vence_en timestamptz, creada_en timestamptz,
                 avisada_en timestamptz, resuelta boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.empresa_id, a.envio_id, a.nivel, a.vence_en, a.creada_en, a.avisada_en,
         e.estado IN ('aceptado', 'rechazado')
    FROM conta.alertas_de_contingencia a
    JOIN conta.envios_dian e ON e.empresa_id = a.empresa_id AND e.id = a.envio_id
   ORDER BY a.creada_en DESC
   LIMIT least(greatest(p_limite, 0), 200)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.alertas_recientes(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.alertas_recientes(integer) TO conta_api;
