-- HU-06.05 Vender sin internet (ADR-0020). Sin señal, la app guarda la venta con un número provisional de su
-- propia serie (P-<dispositivo>-<secuencia>) y la manda al volver la conexión. La API la registra como cualquier
-- venta: número fiscal y hora de emisión de ese momento (la DIAN exige que la emisión coincida con la firma, regla
-- FAD09e). Esta tabla guarda solo lo que dijo el celular, para enlazar el recibo provisional con la factura y para
-- que el dueño vea saltos en la serie de un celular. La hora del celular es declarada: nunca es fecha fiscal.
-- La serie es de una persona en un celular (usuario_id + dispositivo): nadie puede ocupar ni tapar los números de
-- otra persona. usuario_id lo pone la base desde la venta (creada_por); la API no lo escribe.
-- Corre como conta_app. Tabla de negocio con empresa_id, RLS forzado y la política de la empresa actual (ADR-0006).
-- No se edita ni se borra: conta_api solo lee e inserta.

CREATE TABLE conta.ventas_sin_conexion (
  empresa_id uuid NOT NULL,
  venta_id uuid NOT NULL,
  -- Quien cobró: la persona que registró la venta. Lo copia el disparador desde conta.ventas.creada_por.
  usuario_id uuid NOT NULL,
  -- Lo elige la app una vez por instalación: 8 hexadecimales en mayúsculas.
  dispositivo text NOT NULL CHECK (dispositivo ~ '^[0-9A-F]{8}$'),
  -- Serie de esa persona en ese celular, sin saltos: 1, 2, 3…
  secuencia integer NOT NULL CHECK (secuencia BETWEEN 1 AND 999999),
  -- Cuándo dice el celular que vendió. Solo informativa. NULL si era imposible (reloj del celular dañado): la venta se
  -- factura igual y el dueño ve «hora dudosa».
  vendida_en timestamptz,
  recibida_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, venta_id),
  FOREIGN KEY (empresa_id, venta_id) REFERENCES conta.ventas (empresa_id, id),
  -- Un número provisional, una venta: dos ventas de la misma serie no pueden decir que son el mismo recibo.
  UNIQUE (empresa_id, usuario_id, dispositivo, secuencia)
);
--> statement-breakpoint
CREATE INDEX ventas_sin_conexion_por_llegada ON conta.ventas_sin_conexion (empresa_id, recibida_en DESC);
--> statement-breakpoint
-- Defensa en profundidad:
--  * la persona de la serie es quien registró la venta;
--  * solo se enlaza una venta que se emite ahora, o una que se emitió junto a la hora que dice el celular (la venta
--    con señal cuya respuesta se perdió y que el celular reenvía desde su cuaderno);
--  * la hora declarada, si viene, no es del futuro ni de hace más de 30 días ni posterior a la factura.
CREATE FUNCTION conta_sistema.venta_sin_conexion_valida() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
DECLARE
  emitida timestamptz;
  autor uuid;
BEGIN
  SELECT v.emitida_en, v.creada_por INTO emitida, autor
    FROM conta.ventas v WHERE v.empresa_id = NEW.empresa_id AND v.id = NEW.venta_id;
  IF emitida IS NULL THEN
    RAISE EXCEPTION 'La venta no existe' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW.vendida_en IS NOT NULL AND (NEW.vendida_en > now() + interval '5 minutes'
     OR NEW.vendida_en < now() - interval '30 days' OR NEW.vendida_en > emitida + interval '5 minutes') THEN
    RAISE EXCEPTION 'La hora de la venta sin conexión no es válida' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (emitida BETWEEN now() - interval '10 minutes' AND now() + interval '10 minutes'
          OR (NEW.vendida_en IS NOT NULL AND emitida BETWEEN NEW.vendida_en - interval '5 minutes' AND NEW.vendida_en + interval '5 minutes')) THEN
    RAISE EXCEPTION 'Solo una venta que se emite ahora, o a la hora que dice el celular, puede venir de un celular sin conexión'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.usuario_id := autor;
  NEW.recibida_en := now();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER venta_sin_conexion_valida BEFORE INSERT ON conta.ventas_sin_conexion
  FOR EACH ROW EXECUTE FUNCTION conta_sistema.venta_sin_conexion_valida();
--> statement-breakpoint
ALTER TABLE conta.ventas_sin_conexion ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conta.ventas_sin_conexion FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ventas_sin_conexion_de_la_empresa_actual ON conta.ventas_sin_conexion
  TO conta_api
  USING (empresa_id = conta_sistema.empresa_actual())
  WITH CHECK (empresa_id = conta_sistema.empresa_actual());
--> statement-breakpoint
GRANT SELECT, INSERT (empresa_id, venta_id, dispositivo, secuencia, vendida_en) ON conta.ventas_sin_conexion TO conta_api;
