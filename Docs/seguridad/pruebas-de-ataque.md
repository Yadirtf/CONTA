# Pruebas de ataque por historia

Cada historia que toca la API pasa por una **prueba de ataque** antes de abrir su PR. Un agente distinto del
que programó, con el rol de atacante, intenta romper lo nuevo y lo que ya existía. Lo que encuentra se
corrige en el mismo PR, con una prueba que demuestre que el hueco quedó cerrado.

Es la ronda de contrapunto de la [guía del coordinador](../forma-de-trabajo/guia-del-coordinador.md) (sección 3,
paso 2, y sección 4 «Seguridad»), llevada a la práctica: no solo imaginar ataques, sino ejecutarlos.

## 1. Reglas

- **Solo contra el entorno local.** La API y PostgreSQL corren en la misma máquina del agente, con claves
  desechables. Nunca se ataca Render, Neon, Cloudflare ni servicios de terceros (WhatsApp, DIAN, Wompi).
- El atacante **no corrige**: reporta. Quien implementa la historia corrige y agrega la prueba.
- Nada de denegación de servicio: los límites se prueban con el tope y un par de peticiones más.
- El informe no lleva secretos ni datos reales.

## 2. Cómo se corre

1. Levantar el entorno local:
   ```bash
   herramientas/ataque/levantar-entorno-local.sh
   ```
   Deja la API en `http://localhost:3999` con `CONTA_ENTORNO=pruebas`, celulares de prueba con código fijo
   y una base PostgreSQL en el puerto 5433 donde la API usa `conta_api` (sin `BYPASSRLS`).
2. Lanzar el agente [`atacante-de-seguridad`](../../.claude/agents/atacante-de-seguridad.md) con la historia,
   los endpoints nuevos y la ruta del informe. En Claude Code es un subagente del repositorio: se invoca por
   su nombre.
3. Corregir cada hallazgo con una prueba (unitaria, de aislamiento o e2e) que falle antes y pase después.
4. Guardar el informe en `Docs/seguridad/informes/hu-xx-yy.md` con una sección «Cierre» (hallazgo → corrección
   → prueba) y resumirlo en el PR. Si las correcciones son grandes, una segunda corrida las ataca también.
5. Apagar el entorno: `herramientas/ataque/levantar-entorno-local.sh --detener`.

## 3. Qué revisa siempre

Autorización por rol y modo, aislamiento entre empresas (`X-Empresa`, ids ajenos, RLS), segundo factor,
inyección (SQL, JSON con tipos inesperados, caracteres de control), abuso de límites, idempotencia y carreras,
fugas de datos personales (URLs, errores, caché, registros) y reglas fiscales. La tabla completa está en la
definición del agente.

## 4. Registro

| Historia | PR | Ataques | Hallazgos | Estado |
| --- | --- | --- | --- | --- |
| HU-05.01 Buscar cliente por cédula o NIT | #112 | 147 + 162 | 11 (1 alta, 6 medias, 4 bajas) | Todos cerrados ([informe](informes/hu-05-01.md)) |
| HU-05.02 Productos con IVA ya marcado | este PR | 288 + 118 | 6 bajas | Todos cerrados ([informe](informes/hu-05-02.md)) |
| HU-06.01 Vender y emitir la factura en 3 toques | este PR | 237 + 212 | 9 (3 medias, 6 bajas) | 8 cerrados; H6 aceptado como riesgo hasta HU-06.04 ([informe](informes/hu-06-01.md)) |
| HU-06.08 PDF con QR por WhatsApp y correo | este PR | 150 + 126 | 8 (1 media, 7 bajas) | Todos cerrados; el ApplicationResponse forjable queda aceptado hasta el AttachedDocument ([informe](informes/hu-06-08.md)) |
| HU-06.02 POS electrónico | este PR | 146 | 3 bajas | Todos cerrados ([informe](informes/hu-06-02.md)) |
| HU-06.03 Notas crédito y débito | este PR | ~230 | 6 (1 media, 5 bajas) | Todos cerrados; la transición a `aceptado` de los envíos queda para HU-06.04 ([informe](informes/hu-06-03.md)) |
| HU-06.04 Cola de envío y reintentos | este PR | ~105 | 6 (1 media, 5 bajas) | Todos cerrados; queda escrito el riesgo de forjar con la credencial de `conta_api` (ADR-0019) ([informe](informes/hu-06-04.md)) |
| HU-06.05 Vender sin internet | este PR | ~140 | 10 (1 alta, 2 medias, 7 bajas) | Cerrados; quedan la descarga completa del catálogo (B4) y las ventas de quien no vuelve al celular (B7) ([informe](informes/hu-06-05.md)) |
| HU-06.07 Numeración y alertas de rango | este PR | ~190 | 5 (2 medias, 3 bajas) | 4 cerrados; B3 (silenciar con la credencial de `conta_api`) aceptado y escrito en ADR-0021 ([informe](informes/hu-06-07.md)) |
