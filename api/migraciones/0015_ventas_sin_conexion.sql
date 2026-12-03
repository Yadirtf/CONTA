-- HU-06.05 Vender sin internet (ADR-0020). Sin señal, la app guarda la venta con un número provisional de su
-- propia serie (P-<dispositivo>-<secuencia>) y la manda al volver la conexión. La API la registra como cualquier
-- venta: número fiscal y hora de emisión de ese momento (la DIAN exige que la emisión coincida con la firma, regla
-- FAD09e). Esta tabla guarda solo lo que dijo el celular, para enlazar el recibo provisional con la factura y para
-- que el dueño vea saltos en la serie de un celular. La hora del celular es declarada: nunca es fecha fiscal.
-- Corre como conta_app. Tabla de negocio con empresa_id, RLS forzado y la política de la empresa actual (ADR-0006).
-- No se edita ni se borra: conta_api solo lee e inserta.

CREATE TABLE conta.ventas_sin_conexion (
  empresa_id uuid NOT NULL,
  venta_id uuid NOT NULL,
  -- Lo elige la app una vez por instalación: 8 hexadecimales en mayúsculas.
  dispositivo text NOT NULL CHECK (dispositivo ~ '^[0-9A-F]{8}$'),
  -- Serie del celular, sin saltos: 1, 2, 3…
  secuencia integer NOT NULL CHECK (secuencia BETWEEN 1 AND 999999),
  -- Cuándo dice el celular que vendió. Solo informativa.
  vendida_en timestamptz NOT NULL,
  recibida_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, venta_id),
  FOREIGN KEY (empresa_id, venta_id) REFERENCES conta.ventas (empresa_id, id),
  -- Un número provisional, una venta: dos ventas no pueden decir que son el mismo recibo.
  UNIQUE (empresa_id, dispositivo, secuencia)
);
--> statement-breakpoint
CREATE INDEX ventas_sin_conexion_por_dispositivo ON conta.ventas_sin_conexion (empresa_id, dispositivo, secuencia);
--> statement-breakpoint
-- Defensa en profundidad: la hora declarada no es del futuro ni de hace más de 30 días, no es posterior a la
-- factura, y solo se enlaza a una venta que se está emitiendo ahora (no a una venta vieja hecha con señal).
CREATE FUNCTION conta_sistema.venta_sin_conexion_valida() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  emitida timestamptz;
BEGIN
  SELECT v.emitida_en INTO emitida FROM conta.ventas v WHERE v.empresa_id = NEW.empresa_id AND v.id = NEW.venta_id;
  IF emitida IS NULL OR emitida NOT BETWEEN now() - interval '10 minutes' AND now() + interval '10 minutes' THEN
    RAISE EXCEPTION 'Solo una venta que se emite ahora puede venir de un celular sin conexión'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.vendida_en > now() + interval '5 minutes' OR NEW.vendida_en < now() - interval '30 days'
     OR NEW.vendida_en > emitida + interval '5 minutes' THEN
    RAISE EXCEPTION 'La hora de la venta sin conexión no es válida' USING ERRCODE = 'check_violation';
  END IF;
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
