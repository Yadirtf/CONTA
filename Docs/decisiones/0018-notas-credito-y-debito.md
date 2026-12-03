# ADR-0018. Notas crédito y débito: líneas que salen de la factura guardada, serie propia y saldo vigilado en la base

- Estado: Propuesto
- Fecha: 2026-12-03
- Historia: HU-06.03
- Decide: Inge

## Contexto

Una factura aceptada por la DIAN no se edita ni se borra. Se corrige con una **nota crédito** (baja lo cobrado: devolución, anulación, rebaja, ajuste de precio) o una **nota débito** (lo sube: intereses, gastos, cambio de valor, otros). El anexo técnico 1.9 pide para cada nota su XML (`CreditNote` o `DebitNote`), el CUDE con el PIN del software, el concepto (`DiscrepancyResponse`) y la referencia a la factura con su CUFE (`BillingReference`).

**Restricciones duras:**
- Dominio sin frameworks; dinero con tipo exacto.
- Documentos enviados a la DIAN y notas no se editan ni se borran.
- Toda tabla con `empresa_id`, RLS forzado y prueba de aislamiento; `conta_api` sin `BYPASSRLS`.
- Llamadas a la DIAN en cola, idempotentes y con registro de intentos.
- Una nota crédito nunca puede acreditar más de lo que se vendió, aunque lleguen dos a la vez.

**Solución obvia conocida:** un endpoint que recibe el valor de la nota y lo manda a la DIAN.

## Alternativas consideradas (Verbalized Sampling, k = 5 + 5, evaluadas por otro agente)

| # | Alternativa | Prob. | Ronda | Puntaje | Resultado |
| - | ----------- | ----- | ----- | ------- | --------- |
| 1 | Agregado `NotaDeAjuste` aparte; líneas derivadas de la venta guardada; serie propia reservada en una transacción corta; emisión aparte con reparador; `envios_dian` con tipo de documento | 0,35 | completa | 3,9 | Elegida |
| 6 | Defensa en la base: el saldo de cada línea se revisa también en PostgreSQL | 0,06 | cola | 3,4 | Elegida (se combina) |
| 9 | «Cuatro ojos»: una persona propone y otra aprueba | 0,04 | cola | 3,4 | Pospuesta: hoy dueño o contador con motivo obligatorio y auditoría |
| 10 | Reservar saldo («hold») mientras la nota va a la DIAN | 0,03 | cola | 2,8 | Descartada: la nota se cuenta desde que se guarda; no hay nada que soltar |
| 2 | Generalizar `Factura` para que sea también nota | 0,25 | completa | 2,7 | Descartada: mezcla reglas distintas y toca la factura en producción |
| 3 | Solo anulación total | 0,15 | completa | — | Descartada: no cubre devoluciones parciales, lo más común en tienda |
| 4 | Montos libres escritos en la app | 0,12 | completa | — | Descartada: abre la puerta a acreditar más de lo vendido o con otro IVA |
| 5 | Mandar las notas por el proveedor de respaldo | 0,08 | completa | — | Descartada: no existe hoy (HU-06.06) |
| 7 | Nota crédito automática cuando la DIAN rechaza | 0,05 | cola | — | Descartada: una factura rechazada no existe para la DIAN; no se corrige con nota |
| 8 | Resolución interna de numeración para las notas | 0,04 | cola | — | Descartada: la DIAN no autoriza rangos para notas; se numeran sin huecos y basta |

Riesgos que el evaluador pidió cubrir: el CUDE y la raíz del documento al firmar; `BillingReference` y los conceptos; numeración sin reuso; concurrencia, idempotencia y el residuo del redondeo; y el fraude (permiso, motivo, auditoría, aislamiento).

## Decisión

La opción 1 con la defensa en la base de la 6.

- **Las líneas salen de la factura guardada.** La app manda solo el orden del producto y la cantidad (devolución) o el valor a rebajar (rebaja y ajuste de precio). Base e IVA se calculan con la regla del catálogo. La última unidad que queda toma el saldo exacto, así las partes suman al centavo lo vendido. La anulación acredita todo y solo se permite sin notas crédito previas. Los cargos de la nota débito traen su descripción, valor y tratamiento de IVA.
- **Serie propia NC y ND por empresa**, en `consecutivos_de_notas`. Se reserva con un `INSERT … ON CONFLICT DO UPDATE` en la transacción que guarda la nota. Un disparador exige que suba de a uno y otro, diferido, que cada número tomado tenga su nota.
- **Saldo en la base, sin tabla de saldo.** El evaluador sugirió una tabla de saldo por línea. Se eligió en su lugar un candado por venta (`pg_advisory_xact_lock`, el mismo en la API y en el disparador) y un disparador diferido que suma todas las líneas de crédito de la venta y las compara con lo vendido en cantidad, base e IVA. Razones: no hay una fila más que mantener ni que pueda quedar desfasada, las tablas siguen siendo solo de inserción (inmutables) y el candado ya serializa las notas de una venta.
- **Solo facturas aceptadas.** La nota exige que la venta sea factura (el tiquete POS se ajusta con otro documento, en otra historia) y que su envío esté `aceptado`. Lo revisan el caso de uso y un disparador.
- **Emisión como la de la venta.** Se guarda la nota y su emisión pendiente en una transacción; después se arma el XML con el emisor y el CUFE tal como quedaron en la factura firmada, se firma y se deja en la cola de la DIAN con `tipo` `nota-credito` o `nota-debito`. El archivo lleva el prefijo `nc` o `nd`. Si falla, el reparador la retoma con el mismo número y el mismo CUDE.
- **Coherencia del envío.** `envios_dian.tipo` queda amarrado a la raíz del XML firmado, y el enlace nota → envío exige que el XML tenga el número de la nota y el CUFE de la factura de su venta.
- **Notas débito con tope.** Sumadas, no pasan del total de la factura; no caen sobre una factura acreditada entera y son hasta 10 por factura, así siempre quedan puestos para corregir con notas crédito. La anulación exige que la factura no tenga ninguna nota, también débito. Lo revisan el dominio y la base. Revertir un cargo con una nota crédito queda para el modo contador (hallazgo M1 del atacante).
- **Quién.** `Permiso.AnularDocumentos` (dueño y contador). El motivo es obligatorio (5 a 200 letras) y va a la DIAN. Topes: 50 notas por factura y 300 al día por empresa y por persona.
- **Idempotencia.** El id lo pone la app; el mismo id con el mismo pedido devuelve la nota guardada y con otro pedido responde 409 (`nota.id-en-uso`).
- **App.** En «Mis ventas», dueño y contador ven «Corregir» en las facturas aprobadas: anular toda la venta o decir cuántas unidades devolvieron, y por qué. Rebajas y notas débito quedan en la API para el modo contador.

## Descartes relevantes

- **Cuatro ojos (9):** sube la seguridad contra un empleado deshonesto, pero frena al tendero que está solo. Se reconsidera con los informes del modo contador (EP-16).
- **Tabla de saldo (sugerencia del evaluador):** reemplazada por el candado y el disparador, como se explica arriba.

## Consecuencias

- **Lo que se gana:** una nota nunca acredita más de lo vendido, ni desde la API ni escribiendo directo en la base. La numeración no tiene huecos. La factura nunca cambia.
- **Lo que se pierde:** el disparador recorre las líneas de la venta en cada nota (a lo sumo 100 líneas y 50 notas por factura). Lo vendido por peso solo se corrige anulando desde la app.
- **Para revertir:** quitar los endpoints deja las notas guardadas; las tablas son de solo inserción y se conservan por ley.
