-- HU-06.03 Notas crédito y débito (ADR-0018). Corre como conta_app.
-- Una factura aceptada por la DIAN nunca se edita: se corrige con una nota que la referencia. Reglas que la base
-- sostiene aunque la API falle:
--   * una nota no se edita ni se borra (conta_api solo lee e inserta);
--   * cada serie (NC, ND) numera sin huecos ni repetidos, como la resolución de la factura (0009);
--   * una nota solo corrige una factura electrónica que la DIAN ya aceptó;
--   * lo acreditado de cada línea nunca pasa de lo vendido (cantidad, base e IVA), con las notas de una venta en fila;
--   * el envío de una nota lleva su tipo amarrado a la raíz del XML firmado, y la nota referencia el CUFE de su factura.

-- 1. Envíos a la DIAN: qué documento UBL lleva cada uno (raíz del XML). Decide el prefijo del archivo (fv, nc, nd).
CREATE FUNCTION conta_sistema.tipo_del_xml(xml_firmado text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN xpath_exists('/i:Invoice', x, ns) THEN 'factura'
           WHEN xpath_exists('/c:CreditNote', x, ns) THEN 'nota-credito'
           WHEN xpath_exists('/d:DebitNote', x, ns) THEN 'nota-debito'
         END
    FROM (SELECT xml_firmado::xml AS x,
                 ARRAY[ARRAY['i', 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'],
                       ARRAY['c', 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'],
                       ARRAY['d', 'urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2']] AS ns) AS t
$$;
--> statement-breakpoint
-- La clase (con qué software y set de pruebas se envía) de una nota es la de la factura que corrige: la nota crédito
-- lleva un solo CreditNoteTypeCode 91 y la débito no tiene código. La factura y el POS siguen igual que en 0011.
CREATE OR REPLACE FUNCTION conta_sistema.clase_del_xml(xml_firmado text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN cardinality(factura) = 1 THEN CASE factura[1]::text WHEN '01' THEN 'factura' WHEN '20' THEN 'pos' END
           WHEN cardinality(credito) = 1 AND credito[1]::text = '91' THEN 'factura'
           WHEN debito AND cardinality(codigos_de_debito) = 0 THEN 'factura'
         END
    FROM (SELECT xpath('/i:Invoice/cbc:InvoiceTypeCode/text()', x, ns) AS factura,
                 xpath('/c:CreditNote/cbc:CreditNoteTypeCode/text()', x, ns) AS credito,
                 xpath_exists('/d:DebitNote', x, ns) AS debito,
                 xpath('/d:DebitNote/cbc:*[contains(local-name(), ''TypeCode'')]', x, ns) AS codigos_de_debito
            FROM (SELECT xml_firmado::xml AS x,
                         ARRAY[ARRAY['i', 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'],
                               ARRAY['c', 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'],
                               ARRAY['d', 'urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2'],
                               ARRAY['cbc', 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2']] AS ns) AS s) AS t
$$;
--> statement-breakpoint
ALTER TABLE conta.envios_dian
  ADD COLUMN tipo text NOT NULL DEFAULT 'factura' CHECK (tipo IN ('factura', 'nota-credito', 'nota-debito'));
--> statement-breakpoint
ALTER TABLE conta.envios_dian
  ADD CONSTRAINT envios_dian_tipo_del_documento CHECK (conta_sistema.tipo_del_xml(xml_firmado) IS NOT DISTINCT FROM tipo);
--> statement-breakpoint
ALTER TABLE conta.envios_dian ADD CONSTRAINT envios_dian_empresa_id_id_tipo_key UNIQUE (empresa_id, id, tipo);
--> statement-breakpoint
-- Una venta solo se enlaza con el envío de una factura (o tiquete POS), nunca con el de una nota.
ALTER TABLE conta.emisiones_de_venta
  ADD COLUMN tipo text NOT NULL DEFAULT 'factura' CHECK (tipo = 'factura');
--> statement-breakpoint
ALTER TABLE conta.emisiones_de_venta
  ADD CONSTRAINT emisiones_de_venta_del_envio_de_una_factura
  FOREIGN KEY (empresa_id, envio_id, tipo) REFERENCES conta.envios_dian (empresa_id, id, tipo);
--> statement-breakpoint

-- 2. Notas. Solo corrigen facturas electrónicas (la clase de la venta, amarrada por llave foránea): el tiquete POS se
--    ajusta con otro documento (nota de ajuste del documento equivalente) que llega en otra historia.
CREATE TABLE conta.notas (
  empresa_id uuid NOT NULL REFERENCES conta.empresas (id),
  id uuid NOT NULL,
  huella text NOT NULL CHECK (huella ~ '^[0-9a-f]{64}$'),
  venta_id uuid NOT NULL,
  clase_de_la_venta text NOT NULL DEFAULT 'factura' CHECK (clase_de_la_venta = 'factura'),
  tipo text NOT NULL CHECK (tipo IN ('credito', 'debito')),
  concepto text NOT NULL,
  motivo text NOT NULL CHECK (char_length(motivo) BETWEEN 5 AND 200 AND motivo !~ '[\x01-\x1f\x7f-\x9f]'),
  prefijo text NOT NULL,
  consecutivo bigint NOT NULL CHECK (consecutivo >= 1),
  emitida_en timestamptz NOT NULL,
  -- Pesos con centavos; nunca float (ADR-0005).
  base numeric(14, 2) NOT NULL CHECK (base >= 0),
  iva numeric(14, 2) NOT NULL CHECK (iva >= 0),
  total numeric(14, 2) NOT NULL CHECK (total > 0 AND total <= 1000000000 AND total = base + iva),
  creada_por uuid NOT NULL REFERENCES conta_identidad.usuarios (id),
  PRIMARY KEY (empresa_id, id),
  UNIQUE (empresa_id, id, tipo),
  -- Un número, una nota (la DIAN no admite duplicados).
  UNIQUE (empresa_id, tipo, consecutivo),
  CHECK ((tipo, prefijo) IN (('credito', 'NC'), ('debito', 'ND'))),
  CHECK (
    (tipo = 'credito' AND concepto IN ('devolucion', 'anulacion', 'rebaja', 'ajuste-de-precio'))
    OR (tipo = 'debito' AND concepto IN ('intereses', 'gastos', 'cambio-de-valor', 'otros'))
  ),
  FOREIGN KEY (empresa_id, venta_id, clase_de_la_venta) REFERENCES conta.ventas (empresa_id, id, clase)
);
--> statement-breakpoint
CREATE INDEX notas_por_venta ON conta.notas (empresa_id, venta_id);
--> statement-breakpoint
CREATE INDEX notas_por_fecha ON conta.notas (empresa_id, emitida_en);
--> statement-breakpoint
ALTER TABLE conta.notas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.notas FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY notas_de_la_empresa_actual ON conta.notas
  TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual())
  WITH CHECK (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT, INSERT ON conta.notas TO conta_api;
--> statement-breakpoint

-- 3. Series de numeración de las notas: una por empresa y tipo. La DIAN no autoriza rangos para las notas; el
--    software numera solo. `siguiente` es el próximo libre: reservar es un INSERT … ON CONFLICT DO UPDATE en la
--    transacción que guarda la nota, así que un fallo devuelve el número y dos notas a la vez no reciben el mismo.
CREATE TABLE conta.consecutivos_de_notas (
  empresa_id uuid NOT NULL REFERENCES conta.empresas (id),
  tipo text NOT NULL CHECK (tipo IN ('credito', 'debito')),
  siguiente bigint NOT NULL CHECK (siguiente >= 2),
  PRIMARY KEY (empresa_id, tipo)
);
--> statement-breakpoint
ALTER TABLE conta.consecutivos_de_notas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.consecutivos_de_notas FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY consecutivos_de_notas_de_la_empresa_actual ON conta.consecutivos_de_notas
  TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual())
  WITH CHECK (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT, INSERT ON conta.consecutivos_de_notas TO conta_api;
--> statement-breakpoint
GRANT UPDATE (siguiente) ON conta.consecutivos_de_notas TO conta_api;
--> statement-breakpoint
-- Una serie nace con su primer número tomado (siguiente = 2) y después solo sube de a uno: ni huecos ni saltos.
CREATE FUNCTION conta_sistema.serie_de_notas_de_a_uno() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.siguiente <> 2 THEN
    RAISE EXCEPTION 'Una serie de notas empieza en el número 1' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.siguiente <> OLD.siguiente + 1 THEN
    RAISE EXCEPTION 'La serie de notas solo sube de a uno' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER serie_de_notas_de_a_uno BEFORE INSERT OR UPDATE OF siguiente ON conta.consecutivos_de_notas
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.serie_de_notas_de_a_uno();
--> statement-breakpoint
-- Al confirmar, cada número tomado tiene su nota: tomar sin emitir dejaría un hueco.
CREATE FUNCTION conta_sistema.numero_de_nota_con_nota() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM conta.notas n
     WHERE n.empresa_id = NEW.empresa_id AND n.tipo = NEW.tipo AND n.consecutivo = NEW.siguiente - 1
  ) THEN
    RAISE EXCEPTION 'Un número de nota quedó sin nota' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER numero_de_nota_con_nota AFTER INSERT OR UPDATE OF siguiente ON conta.consecutivos_de_notas
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.numero_de_nota_con_nota();
--> statement-breakpoint

-- 4. Líneas de la nota. La de crédito apunta a la línea de la factura que corrige (orden_de_venta) y gasta de su
--    saldo; el cargo de una nota débito no apunta a ninguna. cantidad_devuelta es lo que vuelve al negocio (la
--    rebaja no devuelve mercancía).
CREATE TABLE conta.lineas_de_nota (
  empresa_id uuid NOT NULL,
  nota_id uuid NOT NULL,
  orden smallint NOT NULL CHECK (orden BETWEEN 1 AND 100),
  orden_de_venta smallint CHECK (orden_de_venta BETWEEN 1 AND 100),
  descripcion text NOT NULL CHECK (char_length(descripcion) BETWEEN 1 AND 300 AND descripcion !~ '[\x01-\x1f\x7f-\x9f]'),
  codigo text CHECK (codigo ~ '^[A-Z0-9._-]{1,40}$'),
  unidad text NOT NULL CHECK (unidad IN ('94', 'KGM', 'GRM', 'LBR', 'LTR', 'MLT', 'MTR', 'HUR')),
  cantidad numeric(13, 6) NOT NULL CHECK (cantidad > 0),
  cantidad_devuelta numeric(13, 6) NOT NULL CHECK (cantidad_devuelta >= 0 AND cantidad_devuelta <= cantidad),
  tipo_de_iva text NOT NULL CHECK (tipo_de_iva IN ('gravado', 'exento', 'excluido')),
  tarifa_iva text CHECK (tarifa_iva IN ('19', '5', '0')),
  base numeric(14, 2) NOT NULL CHECK (base >= 0),
  iva numeric(14, 2) NOT NULL CHECK (iva >= 0),
  total numeric(14, 2) NOT NULL CHECK (total > 0 AND total = base + iva),
  PRIMARY KEY (empresa_id, nota_id, orden),
  FOREIGN KEY (empresa_id, nota_id) REFERENCES conta.notas (empresa_id, id),
  CHECK (
    (tipo_de_iva, coalesce(tarifa_iva, 'ninguna'))
      IN (('gravado', '19'), ('gravado', '5'), ('exento', '0'), ('excluido', 'ninguna'))
  ),
  CHECK (tipo_de_iva = 'gravado' OR iva = 0)
);
--> statement-breakpoint
ALTER TABLE conta.lineas_de_nota ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.lineas_de_nota FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY lineas_de_nota_de_la_empresa_actual ON conta.lineas_de_nota
  TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual())
  WITH CHECK (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT, INSERT ON conta.lineas_de_nota TO conta_api;
--> statement-breakpoint

-- 5. Antes de insertar la nota: las notas de una venta van en fila (candado por venta hasta el final de la
--    transacción), con la hora actual, con un número ya tomado de su serie, sobre una factura que la DIAN aceptó y
--    sin pasar de 50 notas por factura.
CREATE FUNCTION conta_sistema.nota_sobre_factura_aceptada() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notas:' || NEW.empresa_id::text || ':' || NEW.venta_id::text));
  IF NEW.emitida_en NOT BETWEEN now() - interval '10 minutes' AND now() + interval '10 minutes' THEN
    RAISE EXCEPTION 'La nota se emite con la hora actual' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM conta.consecutivos_de_notas c
     WHERE c.empresa_id = NEW.empresa_id AND c.tipo = NEW.tipo AND NEW.consecutivo < c.siguiente
  ) THEN
    RAISE EXCEPTION 'La nota no tiene un número tomado de su serie' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM conta.emisiones_de_venta ev
      JOIN conta.envios_dian e ON e.empresa_id = ev.empresa_id AND e.id = ev.envio_id
     WHERE ev.empresa_id = NEW.empresa_id AND ev.venta_id = NEW.venta_id AND e.estado = 'aceptado'
  ) THEN
    RAISE EXCEPTION 'Solo se corrige una factura que la DIAN aceptó' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM conta.notas n WHERE n.empresa_id = NEW.empresa_id AND n.venta_id = NEW.venta_id) >= 50 THEN
    RAISE EXCEPTION 'La factura llegó al máximo de notas' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER nota_sobre_factura_aceptada BEFORE INSERT ON conta.notas
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.nota_sobre_factura_aceptada();
--> statement-breakpoint

-- 6. Al confirmar: la nota cuadra con sus líneas; cada línea de crédito apunta a una línea de su venta con el mismo
--    IVA; y, sumando todas las notas crédito de la venta, nada pasa de lo vendido en cantidad, base ni IVA. Corre al
--    insertar la nota y al insertar una línea (también una agregada después, en otra transacción).
CREATE FUNCTION conta_sistema.revisar_nota(empresa uuid, nota uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  n record;
  sumas record;
BEGIN
  SELECT * INTO n FROM conta.notas WHERE empresa_id = empresa AND id = nota;
  IF n IS NULL THEN
    RAISE EXCEPTION 'La línea no tiene nota' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) AS cuantas, coalesce(sum(base), 0) AS base, coalesce(sum(iva), 0) AS iva, coalesce(sum(total), 0) AS total
    INTO sumas FROM conta.lineas_de_nota l WHERE l.empresa_id = empresa AND l.nota_id = nota;
  IF sumas.cuantas = 0 OR sumas.base <> n.base OR sumas.iva <> n.iva OR sumas.total <> n.total THEN
    RAISE EXCEPTION 'La nota no cuadra con sus líneas' USING ERRCODE = 'check_violation';
  END IF;
  IF n.tipo = 'debito' THEN
    IF EXISTS (SELECT 1 FROM conta.lineas_de_nota l WHERE l.empresa_id = empresa AND l.nota_id = nota
                 AND (l.orden_de_venta IS NOT NULL OR l.cantidad_devuelta <> 0)) THEN
      RAISE EXCEPTION 'Un cargo de nota débito no devuelve mercancía' USING ERRCODE = 'check_violation';
    END IF;
    -- Una nota débito sube lo cobrado de una factura viva y, sumadas, no pasan de lo vendido.
    SELECT v.total AS vendido,
           coalesce(sum(o.total) FILTER (WHERE o.tipo = 'credito'), 0) AS acreditado,
           coalesce(sum(o.total) FILTER (WHERE o.tipo = 'debito'), 0) AS debitado,
           count(*) FILTER (WHERE o.tipo = 'debito') AS debitos
      INTO sumas
      FROM conta.ventas v LEFT JOIN conta.notas o ON o.empresa_id = v.empresa_id AND o.venta_id = v.id
     WHERE v.empresa_id = empresa AND v.id = n.venta_id
     GROUP BY v.total;
    -- Corre al guardar la nota débito, con las notas previas ya en fila por el candado de la venta.
    IF sumas.debitado > sumas.vendido OR sumas.debitos > 10 OR sumas.acreditado >= sumas.vendido THEN
      RAISE EXCEPTION 'La nota débito no cabe en la factura' USING ERRCODE = 'check_violation';
    END IF;
    RETURN;
  END IF;
  -- La anulación devuelve la factura entera: solo sobre una factura sin otras notas.
  IF n.concepto = 'anulacion' AND EXISTS (
    SELECT 1 FROM conta.notas o WHERE o.empresa_id = empresa AND o.venta_id = n.venta_id AND o.id <> nota
  ) THEN
    RAISE EXCEPTION 'Solo se anula una factura sin otras notas' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM conta.lineas_de_nota l
      LEFT JOIN conta.lineas_de_venta v ON v.empresa_id = l.empresa_id AND v.venta_id = n.venta_id AND v.orden = l.orden_de_venta
     WHERE l.empresa_id = empresa AND l.nota_id = nota
       AND (v.orden IS NULL OR v.tipo_de_iva <> l.tipo_de_iva OR v.tarifa_iva IS DISTINCT FROM l.tarifa_iva)
  ) THEN
    RAISE EXCEPTION 'La línea de la nota no es de su factura' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM conta.lineas_de_venta v
      JOIN (SELECT l.orden_de_venta, sum(l.cantidad_devuelta) AS cantidad, sum(l.base) AS base, sum(l.iva) AS iva
              FROM conta.lineas_de_nota l
              JOIN conta.notas o ON o.empresa_id = l.empresa_id AND o.id = l.nota_id
             WHERE o.empresa_id = empresa AND o.venta_id = n.venta_id AND o.tipo = 'credito'
             GROUP BY l.orden_de_venta) AS a ON a.orden_de_venta = v.orden
     WHERE v.empresa_id = empresa AND v.venta_id = n.venta_id
       AND (a.cantidad > v.cantidad OR a.base > v.base OR a.iva > v.iva)
  ) THEN
    RAISE EXCEPTION 'Las notas crédito pasan de lo vendido' USING ERRCODE = 'check_violation';
  END IF;
END $$;
--> statement-breakpoint
-- Cada rama lee su propio campo: NEW de una nota no tiene nota_id y el de una línea no tiene id.
CREATE FUNCTION conta_sistema.nota_cuadra() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'notas' THEN
    PERFORM conta_sistema.revisar_nota(NEW.empresa_id, NEW.id);
  ELSE
    PERFORM conta_sistema.revisar_nota(NEW.empresa_id, NEW.nota_id);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER nota_cuadra AFTER INSERT ON conta.notas
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.nota_cuadra();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER linea_de_nota_cuadra AFTER INSERT ON conta.lineas_de_nota
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.nota_cuadra();
--> statement-breakpoint

-- 7. Qué envío a la DIAN lleva cada nota: del tipo que le corresponde, y el XML firmado tiene el número de la nota y
--    referencia el CUFE de la factura aceptada de su venta (no la de otra).
CREATE TABLE conta.emisiones_de_nota (
  empresa_id uuid NOT NULL,
  nota_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('credito', 'debito')),
  envio_id uuid NOT NULL,
  tipo_del_envio text NOT NULL,
  PRIMARY KEY (empresa_id, nota_id),
  UNIQUE (empresa_id, envio_id),
  CHECK ((tipo, tipo_del_envio) IN (('credito', 'nota-credito'), ('debito', 'nota-debito'))),
  FOREIGN KEY (empresa_id, nota_id, tipo) REFERENCES conta.notas (empresa_id, id, tipo),
  FOREIGN KEY (empresa_id, envio_id, tipo_del_envio) REFERENCES conta.envios_dian (empresa_id, id, tipo)
);
--> statement-breakpoint
ALTER TABLE conta.emisiones_de_nota ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.emisiones_de_nota FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY emisiones_de_nota_de_la_empresa_actual ON conta.emisiones_de_nota
  TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual())
  WITH CHECK (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT, INSERT ON conta.emisiones_de_nota TO conta_api;
--> statement-breakpoint
CREATE FUNCTION conta_sistema.emision_de_nota_coherente() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  documento xml;
  ns text[] := ARRAY[ARRAY['c', 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'],
                     ARRAY['d', 'urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2'],
                     ARRAY['cac', 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'],
                     ARRAY['cbc', 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2']];
  numero_de_la_nota text;
  cufe_de_la_factura text;
BEGIN
  SELECT e.xml_firmado::xml INTO documento FROM conta.envios_dian e WHERE e.empresa_id = NEW.empresa_id AND e.id = NEW.envio_id;
  SELECT n.prefijo || n.consecutivo INTO numero_de_la_nota FROM conta.notas n WHERE n.empresa_id = NEW.empresa_id AND n.id = NEW.nota_id;
  SELECT e.cufe INTO cufe_de_la_factura
    FROM conta.notas n
    JOIN conta.emisiones_de_venta ev ON ev.empresa_id = n.empresa_id AND ev.venta_id = n.venta_id
    JOIN conta.envios_dian e ON e.empresa_id = ev.empresa_id AND e.id = ev.envio_id
   WHERE n.empresa_id = NEW.empresa_id AND n.id = NEW.nota_id;
  IF documento IS NULL OR cufe_de_la_factura IS NULL
     OR (xpath('/*/cbc:ID/text()', documento, ns))[1]::text IS DISTINCT FROM numero_de_la_nota
     OR cardinality(xpath('/*/cac:BillingReference/cac:InvoiceDocumentReference/cbc:UUID/text()', documento, ns)) <> 1
     OR (xpath('/*/cac:BillingReference/cac:InvoiceDocumentReference/cbc:UUID/text()', documento, ns))[1]::text
        IS DISTINCT FROM cufe_de_la_factura THEN
    RAISE EXCEPTION 'El envío no es el documento de esta nota' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER emision_de_nota_coherente BEFORE INSERT ON conta.emisiones_de_nota
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.emision_de_nota_coherente();
--> statement-breakpoint

-- 8. Notas guardadas cuyo documento falta firmar y encolar. Como la cola de emisión de ventas (0009): vive en
--    conta_sistema sin RLS y solo guarda ids, la hora, los intentos y el código de la última falla. Dentro de una
--    petición, la API la filtra siempre por conta_sistema.empresa_actual().
CREATE TABLE conta_sistema.cola_emision_notas (
  empresa_id uuid NOT NULL,
  nota_id uuid NOT NULL,
  ejecutar_en timestamptz NOT NULL,
  intentos integer NOT NULL DEFAULT 0 CHECK (intentos >= 0),
  ultima_falla text CHECK (ultima_falla ~ '^[A-Za-z0-9._-]{1,64}$'),
  PRIMARY KEY (empresa_id, nota_id),
  FOREIGN KEY (empresa_id, nota_id) REFERENCES conta.notas (empresa_id, id)
);
--> statement-breakpoint
CREATE INDEX cola_emision_notas_por_hora ON conta_sistema.cola_emision_notas (ejecutar_en);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON conta_sistema.cola_emision_notas TO conta_api;
--> statement-breakpoint

-- 9. El cupo diario por persona también cuenta notas (tope contra un guion que vacíe el saldo de las facturas).
ALTER TABLE conta_sistema.cupos_diarios DROP CONSTRAINT cupos_diarios_recurso_check;
--> statement-breakpoint
ALTER TABLE conta_sistema.cupos_diarios ADD CONSTRAINT cupos_diarios_recurso_check CHECK (recurso IN ('productos', 'ventas', 'notas'));
