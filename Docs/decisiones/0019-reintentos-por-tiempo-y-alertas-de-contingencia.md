# ADR-0019. Cola de envío: reintentos por tiempo, transiciones vigiladas por la base y alertas de contingencia

- Estado: Propuesto
- Fecha: 2026-12-03
- Historia: HU-06.04
- Decide: Inge

## Contexto

HU-06.04: «Como dueño, quiero que mis facturas se envíen aunque la DIAN esté caída». Criterios:

1. Con la DIAN caída, el documento queda en cola y se reintenta con espera exponencial.
2. Cada intento queda registrado con fecha, hora y respuesta.
3. Si se acerca el plazo legal de contingencia, se genera una alerta en la consola.

Lo que había (ADR-0008):

- **Cola:** una tabla outbox (`conta_sistema.cola_envios_dian`), con un despertador en proceso y el Worker de Cloudflare como respaldo.
- **Intentos:** `conta.intentos_envio_dian`, de solo inserción, ya guarda fecha, operación, resultado y detalle. El criterio 2 ya se cumplía.
- **Límite de intentos:** el envío pasaba a `fallido` (final) tras **12 llamadas en total**:
  - con la DIAN caída, eso ocurría en unas 6 horas;
  - con la DIAN lenta validando, en unos 30 minutos, porque las consultas también cuentan.

  Por eso el criterio 1 no se cumplía.
- **Despertador:** recordaba solo la hora más próxima. Las demás las recuperaba el Worker, que corre de lunes a sábado.
- **Hueco abierto (informe de HU-06.03):** `conta_api` podía escribir `estado = 'aceptado'` sin respuesta de la DIAN. Tenía permiso de UPDATE sobre las columnas de estado y no había reglas de transición en la base.
- **La consola no tiene inicio de sesión** ni administradores en la API. ADR-0013 dice: «mientras tanto, la consola no expone datos».

## Alternativas consideradas (Verbalized Sampling)

Las calificó un agente evaluador que no generó las alternativas. Dimensión: diseño y arquitectura, con estos pesos:

- cambiar de proveedor: 25 %;
- simplicidad: 25 %;
- probar sin red ni base: 20 %;
- costo por cliente: 15 %;
- tiempo: 15 %.

| # | Alternativa | Prob. | Ronda | Puntaje |
| - | ----------- | ----- | ----- | ------- |
| 1 | Cola en tabla, reintentos por tiempo (7 días), plazo en el dominio, tabla de alertas y `GET /interno/alertas` | 0,35 | Completa | **4,35** |
| 2 | pg-boss con reintentos nativos y alerta en logs o Sentry | 0,25 | Completa | 2,70 |
| 3 | Alerta calculada a pedido; la consola la lee con el token interno detrás de Cloudflare Access | 0,15 | Completa | Viola ADR-0013 |
| 4 | Correo a soporte (Brevo) y registro en tabla | 0,15 | Completa | 3,75 |
| 5 | Construir ya el inicio de sesión de la consola | 0,10 | Completa | 2,60 |
| 6 | La alerta también al dueño en la app, con RLS | 0,08 | Cola | 3,75 |
| 7 | El Worker publica las alertas en un KV que lee la consola | 0,06 | Cola | Viola ADR-0013 |
| 8 | Una issue de GitHub por alerta | 0,05 | Cola | Duplica la 4 y saca datos a GitHub |
| 9 | Pasar a contingencia por talonario al vencer el plazo | 0,04 | Cola | Otra regla fiscal, otra historia |
| 10 | Aviso por WhatsApp (plantilla nueva de Meta) | 0,03 | Cola | Duplica la 4 |

## Decisión

Combinación **1 + 4**, las dos de la ronda completa, como recomendó el evaluador.

- **Reintentos por tiempo (dominio):**
  - Se reintenta sin tope de llamadas durante **7 días** desde la solicitud.
  - Las esperas son exponenciales con techo de 1 hora tras una falla. Mientras la DIAN valida, son de hasta 5 minutos.
  - Pasados los 7 días, el envío queda `fallido` y lo revisa una persona.
  - `politica-de-reintentos.ts` dice cuándo se agotó el tiempo.
- **Plazo legal de contingencia (dominio):**
  - El documento debe llegar a la DIAN en **48 horas** desde la solicitud del envío, que ocurre al emitir.
  - El nivel es `por-vencer` cuando faltan 24 horas o menos, y `vencido` al pasar el plazo.
  - Vive en una constante de `plazo-de-contingencia.ts`. Si el contador confirma otro plazo, solo cambia esa constante y el número en el disparador de 0014.
- **Alertas:**
  - Las levanta el procesador **en la misma transacción** que el intento. Hay una por envío y nivel, en `conta.alertas_de_contingencia` con RLS.
  - Un aviso a soporte sale por correo a `CORREO_DE_ALERTAS`, con el mismo proveedor de HU-06.08.
  - Si el correo falla, se reintenta con espera exponencial: 5 minutos, luego 10, 20... hasta 6 horas.
  - Sin destinatario o sin proveedor, las alertas quedan guardadas.
- **Consulta para soporte:** `GET /interno/alertas`, con el mismo token de los trabajos internos y fuera del contrato OpenAPI. Devuelve solo ids, nivel y horas.
- **Cola:** se mantiene la tabla (ADR-0008). pg-boss no aporta nada que la tabla no tenga, y consultaría la base sin parar.
- **Despertador:** ahora recuerda todas las horas pedidas, hasta 1000. Con la DIAN caída, cada envío pide su reintento y ninguno se pierde hasta que llegue el Worker.
- **Detector de envíos desatendidos** (hallazgo M1 de la prueba de ataque): la alerta no depende solo de que el procesador avance el envío. En cada corrida, `conta_sistema.envios_desatendidos` (solo ids) entrega los envíos abiertos sin trabajo en la cola, o pasados de 24 o 48 horas sin su alerta. `AtenderEnviosDesatendidos` levanta la alerta y vuelve a encolar el envío, sin llamar a la DIAN.
- **Avisos sin duplicar:** cada aviso se reserva 5 minutos antes de mandar el correo, así dos procesos a la vez no lo mandan dos veces.
- **Demora visible al dueño:** tras 3 fallas seguidas con la DIAN, la venta y la nota dicen «Hay una demora para enviarla a la DIAN; seguimos intentando».

### Cierre del hueco: transiciones en la base (migración 0014)

El evaluador recomendó un disparador en vez de un rol aparte para el procesador:

- el despertador corre en el mismo proceso que la API, así que un rol aparte tendría su credencial en el mismo lugar;
- y sumaría otro secreto que rotar.

Lo que la base sostiene ahora, aunque la API falle:

- un envío nace `pendiente`, sin intentos ni respuesta, y su hora de creación la pone la base;
- `aceptado`, `rechazado` y `fallido` son finales;
- un envío no vuelve a `pendiente`, los contadores no bajan y el ZipKey no cambia;
- `aceptado` exige respuesta válida con código `00` y ZipKey;
- al confirmar, `aceptado` y `rechazado` exigen **el último intento** (mismo número) con ese resultado. Los intentos son de solo inserción;
- `fallido` solo llega cuando pasaron 6 días: así nadie calla las alertas marcando fallido;
- un envío abierto siempre tiene su próximo intento, a menos de 2 horas, y los intentos suben de a uno;
- `conta_api` no borra de la cola el trabajo de un envío abierto ni lo aplaza más de 2 horas;
- una alerta solo se inserta si es cierta:
  - el envío no tiene respuesta final;
  - el reloj de la base ya llegó al nivel;
  - el vencimiento lo calcula la base;
- de la alerta solo cambian las columnas del aviso. Una vez avisada, no cambia más.

**Riesgo que queda (escrito a propósito):** quien robe la credencial de `conta_api` puede insertar un intento «aceptado» (o «rechazado») falso y luego marcar el envío. El rechazo falso, además, saca el documento de la cola y calla su alerta. Cerrarlo del todo exige que la respuesta de la DIAN quede firmada y se verifique en la base. Hoy se guarda el ApplicationResponse firmado (HU-06.08), así que una auditoría puede detectarlo. Queda para EP-18.

## Descartes relevantes

- **3 y 7:** la consola mostraría datos sin el inicio de sesión que exige ADR-0013. Cloudflare Access es una barrera, pero no ese inicio de sesión.
- **2 (pg-boss):** abandona ADR-0008, ata los reintentos a una librería que no se prueba sin base, y una alerta que solo queda en logs no la ve nadie.
- **6 (dueño en la app):** es la mejor de la cola. Queda como siguiente incremento para no agrandar la historia. La demora visible en la venta es un primer paso.

## Consecuencias

- **Variable nueva en Render:** `CORREO_DE_ALERTAS` (opcional), la dirección de soporte. Usa `CORREO_BREVO_LLAVE` y `CORREO_REMITENTE`. Sin ella, las alertas quedan guardadas y se leen en `GET /interno/alertas`.
- **Criterio 3 parcial:** la pantalla de la consola llega con la historia del inicio de sesión de la consola (ADR-0013). Hoy la alerta queda guardada, se consulta en el endpoint interno y llega a soporte por correo. Inge lo aceptó así el 2026-12-03: la pantalla pasa a la historia del inicio de sesión de la consola.
- **Costo:** con la DIAN caída, cada documento hace como mucho una llamada por hora. Con 500 clientes y 60 documentos al mes, una caída de un día son unos pocos miles de llamadas cortas. Neon se despierta igual por el Worker.
- **Pruebas que marcan un envío aceptado:** ahora deben hacerlo como el procesador, con el intento que lo respalda (`test/apoyo/dian-de-mentiras.ts`).
- **Antes de aplicar 0014 en Neon:** revisar que no haya envíos «en-validacion» sin ZipKey (hallazgo I4). Una fila así ya no se podría actualizar.
- **Revertir:** quitar los disparadores de 0014 y volver a `MAXIMO_DE_INTENTOS`. La tabla de alertas puede quedarse sin uso.
