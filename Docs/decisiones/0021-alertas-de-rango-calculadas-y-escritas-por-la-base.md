# ADR-0021. Alertas de rango de numeración: estado calculado para el dueño y alertas escritas solo por la base

- Estado: Propuesto
- Fecha: 2026-12-05
- Historia: HU-06.07
- Decide: Inge

## Contexto

HU-06.07: «Dado un rango con menos del 10 % disponible, entonces el dueño y la consola reciben una alerta».

Lo que había:

- `conta.resoluciones_de_numeracion` guarda cada rango que autorizó la DIAN, con su clase (factura o POS), su vigencia y `siguiente`, el próximo número. Solo `siguiente` cambia, y solo sube de a uno con cada venta.
- La venta toma la resolución vigente hoy que tenga números, la de vigencia más reciente.
- Una resolución también se acaba **por fecha**: pasada su vigencia, la DIAN rechaza la factura (FAB10 a FAB12), aunque le queden números.
- La consola no tiene inicio de sesión (ADR-0013). Soporte recibe las alertas de contingencia por correo (`CORREO_DE_ALERTAS`, Brevo) y por `GET /interno/alertas` (ADR-0019).

## Alternativas consideradas (Verbalized Sampling)

Las alternativas, con su probabilidad verbalizada, las generó quien implementó. Las calificó un agente evaluador aparte.

| # | Alternativa | Prob. | Ronda | Puntaje |
| - | ----------- | ----- | ----- | ------- |
| A1 | Estado calculado al leer (`GET /numeracion`) más un detector periódico que levanta alertas, verificadas por la base | 0,35 | Completa | 4,45 |
| A2 | La API levanta la alerta en la transacción de la venta (la solución obvia) | 0,25 | Completa | Descartada |
| A3 | Un disparador `AFTER UPDATE OF siguiente` inserta la alerta | 0,18 | Completa | 3,00 |
| A4 | Notificación push (FCM) al dueño | 0,12 | Completa | 2,60 |
| A5 | Correo al correo fiscal de la empresa | 0,10 | Completa | 3,60 |
| B1 | Pronóstico por ritmo de venta | 0,07 | Cola | 2,95 |
| B2 | Alertar también por vigencia (30 días antes y vencida) | 0,06 | Cola | 4,60 |
| B3 | Aviso al cajero en «Listo» | 0,05 | Cola | 3,50 |
| B4 | Tener en cuenta el relevo (otra resolución ya cargada) | 0,04 | Cola | 3,90 |
| B5 | Franja accionable: lleva a «cargar resolución» | 0,03 | Cola | 4,55 |

Por qué se descartó A2: con INSERT para `conta_api` y sin verificación en la base, la credencial robada podía forjar alertas. Además, solo se dispara si hay ventas, así que no ve el paso del tiempo (B2).

## Decisión

Se combinan **A1 + B2 + B5**, con **B4** ajustado y un piso absoluto en lugar de B1.

1. **Reglas en el dominio** (`dominio/numeracion/`):
   - «Por agotarse»: quedan menos del 10 % del rango o menos de 20 números. Con el piso, un rango de 50 no avisa con solo 5 números; el evaluador lo prefirió a pronosticar.
   - «Por vencer»: faltan 30 días o menos para el fin de la vigencia.
   - «Agotada»: no quedan números.
   - «Vencida»: pasó la vigencia.
   - La aritmética usa enteros grandes: un rango llega a 2^53 − 1.
2. **Dueño y contador:** `GET /numeracion` (`Permiso.VerInformes`) calcula al momento el estado de cada clase. Elige la resolución como la elige la venta.
   - No lleva secretos, así que no pide la verificación reciente de la configuración DIAN. En Colombia el contador suele tramitar la resolución.
   - El cajero no lo ve.
   - La app muestra una franja en el inicio del negocio, con palabras del modo. Es urgente cuando hoy no se puede facturar. El dueño ve además el botón «Cargar resolución».
3. **Relevo (B4 ajustado):** si ya hay otra resolución cargada de la misma clase, con números, sin vencer y que empieza en 30 días o menos, el dueño no recibe la franja. Soporte sí recibe su alerta.
4. **Soporte:** en cada pasada del despertador, `VigilarNumeracion` llama a funciones de la base:
   - `levantar_alertas_de_numeracion`: la base calcula los niveles con `niveles_de_la_resolucion`, que tiene las mismas cifras que el dominio (una prueba de integración compara los bordes), e inserta en `conta.alertas_de_numeracion`.
   - `reservar_avisos_de_numeracion` y `cerrar_avisos_de_numeracion`: un solo correo por pasada con hasta 20 alertas, con espera exponencial si no sale.
   - `alertas_de_numeracion_recientes`: lo que muestra `GET /interno/alertas` en `rangos`.
5. **La API no escribe la tabla:** `conta_api` solo tiene SELECT, con RLS. Todo lo que se escribe lo decide la base, y un disparador vuelve a comprobar que la alerta sea cierta y que las horas sean las de la base.

Estas cuatro funciones son SECURITY DEFINER **que escriben**. Es una excepción a la regla de HU-06.04, donde esas funciones solo leían ids. La prueba de catálogo las nombra una por una con sus argumentos y su resultado. Ninguna recibe datos del negocio, y todas fijan su `search_path`.

## Descartes relevantes

- **A3, disparador en cada venta:** pone la regla en el camino caliente de la venta, y si falla, bloquea ventas. Tampoco ve la vigencia.
- **A4, push:** añade un proveedor y llaves para un aviso que llega con días de margen.
- **A5, correo fiscal:** manda datos a un tercero sin que lo pida.
- **B1, pronóstico:** se puede sumar después en el dominio sin tocar el esquema.

## Prueba de ataque (informe en `Docs/seguridad/informes/hu-06-07.md`)

- **M1:** una persona con muchas empresas y rangos diminutos tapaba las alertas reales. Ahora hay tope de 4 alertas nuevas por empresa al día y se levantan primero las graves. Cada correo lleva como mucho 2 por empresa.
- **M2:** una vigencia `infinity` tumbaba el detector de todas las empresas. Ahora un CHECK limita la vigencia al siglo 2000-2099, igual que el dominio. Además, una fila que falla se salta y no aborta el lote.
- **B1:** una resolución que empieza en 2099 contaba como relevo. Ahora el relevo debe empezar en 30 días o menos. Para soporte, si ninguna sirve hoy, importa la que dejó de servir más recientemente. «Resuelta» exige que la nueva sirva hoy.
- **B2:** quedó acotado por el tope por empresa.

## Riesgo aceptado (B3)

Con la credencial robada de `conta_api` se puede llamar `reservar` y `cerrar(…, true)` y marcar una alerta como avisada sin que salga el correo. También se puede retenerla reservándola cada 5 minutos.

Es el mismo riesgo que ADR-0019 dejó escrito para las alertas de contingencia. Lo mitigan dos cosas:

- `GET /interno/alertas` lista también las avisadas.
- El dueño ve el estado calculado al momento, que no depende de la tabla.

Atarlo de verdad necesita un rol aparte para el despertador (EP-18).

## Consecuencias

- **Lo que se gana:**
  - El dueño ve siempre la verdad del momento, sin tabla intermedia.
  - Soporte recibe alertas que nadie puede inventar.
  - El paso del tiempo también avisa.
- **Lo que se pierde:**
  - Las cifras viven en dos lugares, el dominio y la función SQL, a propósito y con una prueba que las ata.
  - Soporte se entera con la demora del despertador (14 minutos en horario de pruebas).
- **Para revertir:** quitar el paso de `VigilarNumeracion` del procesador interno. El endpoint del dueño no depende de la tabla.
