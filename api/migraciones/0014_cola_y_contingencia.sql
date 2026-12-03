-- HU-06.04 Cola de envío y reintentos (ADR-0019). Corre como conta_app.
-- 1. Cierra el hueco que dejó 0002: conta_api podía poner cualquier estado en conta.envios_dian. Ahora la base
--    sostiene la máquina de estados del dominio aunque la API falle:
--      * un envío nace pendiente, sin intentos ni respuesta, y su hora de creación la pone la base;
--      * aceptado, rechazado y fallido son finales: no cambian más;
--      * no se vuelve a pendiente, los contadores suben de a uno y el ZipKey (no vacío) no cambia una vez puesto;
--      * un envío abierto siempre tiene su próximo intento, a más tardar en 2 horas, y su trabajo en la cola
--        solo se borra cuando terminó (hallazgos M1 y B4 de la prueba de ataque);
--      * aceptado exige respuesta válida con código 00 y ZipKey; rechazado exige respuesta;
--      * aceptado y rechazado exigen, al confirmar, el intento que lo dice con el mismo número;
--      * fallido solo llega cuando se agotó el tiempo de reintentos (7 días; se deja margen de un día).
-- 2. Alertas de contingencia: una por envío y nivel, con RLS, que el procesador levanta cuando el documento se acerca
--    al plazo legal (48 horas) o lo pasa sin llegar a la DIAN. Las lee el aviso a soporte y el endpoint interno.

-- 1. Envíos: nacimiento y transiciones. Antes, los abiertos sin próxima hora (HU-02.03 lo permitía) quedan para ya.
UPDATE conta.envios_dian SET proximo_intento_en = now()
 WHERE estado IN ('pendiente', 'en-validacion') AND proximo_intento_en IS NULL;
--> statement-breakpoint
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
  IF NEW.intentos > OLD.intentos + 1 OR NEW.consultas > OLD.consultas + 1 THEN
    RAISE EXCEPTION 'Los intentos de un envío suben de a uno' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.zip_key IS NOT NULL AND NEW.zip_key IS DISTINCT FROM OLD.zip_key THEN
    RAISE EXCEPTION 'El ZipKey de un envío no cambia' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.zip_key IS NOT NULL AND btrim(NEW.zip_key) = '' THEN
    RAISE EXCEPTION 'El ZipKey no puede ir vacío' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado IN ('pendiente', 'en-validacion')
     AND (NEW.proximo_intento_en IS NULL OR NEW.proximo_intento_en > now() + interval '2 hours') THEN
    RAISE EXCEPTION 'Un envío abierto tiene su próximo intento en menos de 2 horas' USING ERRCODE = 'check_violation';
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

-- La cola de la API (sin RLS, solo ids): conta_api no la vacía ni la aplaza (hallazgo M1). Un trabajo vence a más
-- tardar en 2 horas y solo se borra el de un envío terminado de la empresa de la transacción. El dueño de la base sí.
CREATE FUNCTION conta_sistema.cola_de_envios_cuidada() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user <> 'conta_api' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM conta.envios_dian e
                    WHERE e.empresa_id = OLD.empresa_id AND e.id = OLD.envio_id
                      AND e.estado IN ('aceptado', 'rechazado', 'fallido')) THEN
      RAISE EXCEPTION 'Solo sale de la cola el trabajo de un envío terminado' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.ejecutar_en > now() + interval '2 hours' THEN
    RAISE EXCEPTION 'Un trabajo de la cola vence en menos de 2 horas' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER cola_de_envios_cuidada BEFORE INSERT OR UPDATE OR DELETE ON conta_sistema.cola_envios_dian
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.cola_de_envios_cuidada();
--> statement-breakpoint
CREATE INDEX envios_dian_abiertos ON conta.envios_dian (creado_en) WHERE estado IN ('pendiente', 'en-validacion');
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
  IF NEW.intentos_de_aviso < OLD.intentos_de_aviso OR NEW.intentos_de_aviso > OLD.intentos_de_aviso + 1 THEN
    RAISE EXCEPTION 'Los intentos de aviso suben de a uno' USING ERRCODE = 'check_violation';
  END IF;
  -- Hallazgo M1: la hora del aviso la pone la base y el siguiente aviso no se aplaza más de 7 horas.
  IF NEW.avisada_en IS NOT NULL THEN
    NEW.avisada_en := now();
  END IF;
  IF NEW.proximo_aviso_en > now() + interval '7 hours' THEN
    RAISE EXCEPTION 'El siguiente aviso no se aplaza más de 7 horas' USING ERRCODE = 'check_violation';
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
-- Hallazgo M1: los envíos abiertos que nadie atiende, de todas las empresas, sin depender de la cola: los que no
-- tienen trabajo, o los que pasaron 24 o 48 horas sin la alerta de su nivel. Solo ids; cada uno se atiende después en
-- la transacción de su empresa.
CREATE FUNCTION conta_sistema.envios_desatendidos(p_limite integer)
  RETURNS TABLE (empresa_id uuid, envio_id uuid, sin_trabajo boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT e.empresa_id, e.id, c.envio_id IS NULL
    FROM conta.envios_dian e
    LEFT JOIN conta_sistema.cola_envios_dian c ON c.empresa_id = e.empresa_id AND c.envio_id = e.id
   WHERE e.estado IN ('pendiente', 'en-validacion')
     AND (c.envio_id IS NULL
          OR (e.creado_en <= now() - interval '24 hours' AND NOT EXISTS (
                SELECT 1 FROM conta.alertas_de_contingencia a
                 WHERE a.empresa_id = e.empresa_id AND a.envio_id = e.id
                   AND a.nivel = CASE WHEN e.creado_en <= now() - interval '48 hours' THEN 'vencido' ELSE 'por-vencer' END)))
   ORDER BY e.creado_en
   LIMIT least(greatest(p_limite, 0), 50)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION conta_sistema.envios_desatendidos(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION conta_sistema.envios_desatendidos(integer) TO conta_api;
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
