# ADR-0020. Vender sin internet: venta en espera con número provisional y factura al volver la señal

- Estado: Aceptado por Inge (tarjeta de decisión, 2026-12-03). Falta que un contador valide el riesgo legal (ver Consecuencias).
- Fecha: 2026-12-03
- Historia: HU-06.05
- Decide: Inge

## Contexto

HU-06.05: «Como cajero, quiero vender sin señal, para no perder clientes». Criterios: en modo avión se emiten 10 facturas, quedan guardadas con consecutivos válidos y se envían al volver la conexión; un documento nunca se envía dos veces.

Es nivel 3 (sincronización sin internet, numeración fiscal). La solución obvia, escrita hasta hoy en [arquitectura-limpia.md §6](../arquitectura/arquitectura-limpia.md#6-funcionamiento-sin-internet-app), era que la API le diera a cada celular un bloque de consecutivos de la resolución, el celular numerara sin señal y la API emitiera después con la hora de la venta.

**Hechos normativos** (fuentes: página de la DIAN «Inconvenientes tecnológicos»; Resolución 000165 de 2023, arts. 3, 10, 12 y 37; regla de validación FAD09e del anexo técnico):

- **FAD09e:** la DIAN rechaza una factura cuya fecha de emisión no coincide con la fecha de la firma. La firma solo se hace en el servidor, porque el certificado y la clave técnica nunca salen de él. Por eso, si una venta de las 10:00 se firma a las 15:00 con `IssueDate` de las 10:00, la DIAN la rechaza.
- **Falla propia del facturador** (sin internet): la norma prevé la factura de contingencia (talonario o papel, también generada por un sistema). Lleva una numeración pedida antes a la DIAN y después se transcribe a XML y se transmite, con plazo de 30 días. El tipo de documento para esa transmisión (InvoiceTypeCode 03) está por verificar en el anexo 1.9.
- **Plazo de 48 horas:** aplica a la contingencia atribuible a la DIAN, que ya cubre HU-06.04.
- **Tiquete POS electrónico:** no se encontró una regla de contingencia propia.

**Restricciones duras:**

- La DIAN no recibe números duplicados.
- Los huecos solo se permiten si se explican.
- Los documentos y las ventas no se editan ni se borran.
- El certificado y la clave técnica nunca salen del servidor.
- Se cumple FAD09e.
- El dominio no depende de frameworks y el dinero es exacto.
- Todo con RLS y en capas gratuitas.

## Alternativas (Verbalized Sampling: ronda completa, ronda de cola, contrapunto y evaluador aparte)

El contrapunto generó desde tres roles: auditor de la DIAN, cajero con prisa y atacante. Lo evaluó otro agente con los criterios de diseño y arquitectura: cambiar proveedor 25 %, simplicidad 25 %, probar sin red 20 %, costo 15 % y tiempo 15 %. A las finalistas les aplicó además los criterios de UX.

| # | Alternativa | Prob. | Ronda | Puntaje | Resultado |
| - | ----------- | ----- | ----- | ------- | --------- |
| 1 | Bloque por celular de la resolución normal (la obvia) | 0,35 | completa | — | Descartada: FAD09e, o una firma con fecha falsa; además, numeración fuera de orden |
| 2 | Venta en espera sin número | 0,20 | completa | 4,80 (UX 3,80) | Base, absorbida por la 9 |
| 3 | Factura de contingencia del facturador | 0,18 | completa | 2,45 (UX 3,55) | Aplazada: exige una resolución de contingencia y un tipo 03 validado en habilitación |
| 4 | Firmar en el celular | 0,15 | completa | — | Descartada: el certificado saldría del servidor |
| 5 | Resolución (prefijo) por caja | 0,12 | completa | — | Descartada: FAD09e y un trámite por celular |
| 6 | Bloque que se devuelve | 0,08 | cola | — | Descartada: desorden y riesgo de duplicado |
| 7 | Híbrido por tiempo | 0,06 | cola | 2,20 | Aplazada con la 3; se toma el aviso de pendientes |
| 8 | Relevo por otro celular | 0,05 | cola | 2,30 | Descartada: hardware |
| 9 | Número provisional local y venta en espera | 0,04 | cola | **4,40 (UX 4,25)** | **Elegida** |
| 10 | Pedido por SMS | 0,03 | cola | — | Descartada: costo por mensaje e inseguro |
| B4 | Catálogo guardado en el celular (contrapunto) | 0,06 | contrapunto | — | Requisito de cualquier opción: incluido |

No hubo empate, pero sí un riesgo legal, así que la decisión se llevó a Inge con tres opciones. Inge eligió la recomendada.

## Decisión

Se elige la **9, de la cola**. Toma la base de la 2, suma el catálogo guardado (B4) y los controles del contrapunto.

1. **En el celular.** Si «Confirmar» no tiene señal, la venta se guarda en el **cuaderno sin conexión**, cifrado con el Keystore del sistema por `flutter_secure_storage`. Lleva el mismo id (UUID) del pedido y un **número provisional** `P-<dispositivo>-<secuencia>`:
   - El dispositivo son 8 hexadecimales al azar por instalación.
   - Cada persona lleva su propia serie en el celular, que no baja ni salta. Tiene como mucho 200 ventas esperando.
   - El cuaderno vive en un almacén que no sale del teléfono: en iOS `…ThisDeviceOnly` y en Android sin respaldo automático. En el navegador no se vende sin señal, porque allí no hay cifrado real.
   - El cajero ve «Recibo P-…» y el aviso «su factura sale sola cuando vuelva la señal».
2. **Envío.** Un sincronizador, en la composición de la app, manda las ventas en el orden en que se cobraron:
   - Al abrir la app, al cambiar la sesión y con esperas crecientes mientras haya pendientes.
   - Solo las manda la sesión que las cobró.
   - Una venta sale del cuaderno **solo cuando la API la recibe**.
   - Un rechazo de negocio la deja marcada con su motivo y el botón «Reintentar». Nunca se borra.
   - Si el cuaderno guardado no se puede leer, no se escribe uno vacío encima: no se vende sin señal y se avisa.
3. **En la API.** `POST /ventas` acepta `sinConexion: { dispositivo, secuencia, vendidaEn }`:
   - El número fiscal y la hora de emisión son **los del momento en que llega** (cumple FAD09e). No cambian ni el disparador de ±10 minutos ni la firma.
   - `vendidaEn` es **declarada** y nunca es fecha fiscal. Si es imposible (del futuro más allá de 5 minutos, o de hace más de 30 días, como un reloj que volvió a 1970), la venta se factura igual y se guarda sin hora («hora dudosa»). Rechazarla dejaría la venta sin factura para siempre. Una fecha que no existe (31 de noviembre) da 400.
   - Lo que dijo el celular se guarda en `conta.ventas_sin_conexion` (migración 0015), en la misma transacción que la venta:
     - Tiene RLS y `conta_api` solo puede SELECT e INSERT, sin escribir `usuario_id` ni `recibida_en`.
     - La serie es de **quien cobró**: el disparador copia `usuario_id` de la venta, y la llave es `UNIQUE (empresa_id, usuario_id, dispositivo, secuencia)`. Otra persona con el mismo dispositivo arma su propia serie: no puede ocupar ni tapar los números de nadie (hallazgo A1 del ataque).
     - Si el número ya es de otra venta de la misma serie (un cuaderno copiado), la venta **se factura igual** y sale sin provisional: facturar lo cobrado pesa más que el enlace.
     - Un disparador exige que la venta se emita ahora, o a menos de 5 minutos de la hora que dice el celular, y repite los límites de la hora.
4. **Idempotencia.** `sinConexion` **no entra en la huella**. Si la petición con señal llegó y solo se perdió la respuesta, el reenvío desde el cuaderno es el mismo pedido y la API devuelve la misma venta. En ese caso enlaza el provisional sin cambiar la venta, solo si quien reenvía es quien la cobró.
5. **Catálogo y negocio sin señal.** Cada búsqueda con señal suma lo encontrado a lo recordado, cifrado por negocio, hasta 500 productos. Sin señal, se busca en ello. El precio solo se muestra: la API cobra el del catálogo. Las empresas de cada persona también se recuerdan, para que la app abierta sin señal llegue a «Vender».
6. **Respuesta.** `GET /ventas/:id` y `POST /ventas` devuelven `provisional`, para enlazar el recibo con la factura.
7. **Trazabilidad para el dueño** (pedida por Inge el 2026-12-03). `GET /ventas-sin-conexion`, solo con el permiso de ver informes (dueño y contador), devuelve:
   - la serie de cada persona en cada celular (las 50 más recientes), con quién cobró (celular enmascarado), cuántos recibos llegaron, el más alto, cuáles faltan (los primeros 50 y el total) y cuáles llegaron fuera de orden;
   - los 100 recibos más recientes, cada uno con su factura, quién lo cobró, la hora que dijo el celular (o «dudosa») y la hora de llegada.

   En la app es la pantalla «Ventas sin internet», en el inicio del negocio. Un recibo que falta es una venta que sigue en un celular sin señal o que se borró del teléfono. Uno fuera de orden es una venta que estuvo atascada o una puesta para tapar un salto.

## Descartes relevantes

- **La obvia (1)** choca con FAD09e: obliga a firmar con una hora falsa o a emitir con otra hora que la de la venta, y además numera fuera de orden. Por eso se corrige `arquitectura-limpia.md` §6 y la decisión abierta de su §10.
- **De la cola se descarta la 6:** reciclar números que estuvieron en un celular desordena la numeración y arriesga duplicados ante la DIAN.
- **La 3 (contingencia) queda aplazada, no descartada.** Es lo que la norma prevé para la falla del facturador. Para activarla hace falta:
  - una resolución de contingencia vigente por negocio, cargada en la configuración DIAN (HU-07.04);
  - el XML de transmisión (tipo 03) validado en habilitación;
  - bloques pequeños por celular, con caducidad, y un registro de números entregados, usados y anulados con su motivo;
  - una alarma del plazo de 30 días;
  - que no aplique al tiquete POS.
  
  Esta decisión la deja preparada: el número provisional y `conta.ventas_sin_conexion` sirven de base para ese registro.

## Consecuencias

**Se gana:**

- Se vende en modo avión con el mismo botón, sin huecos fiscales (el número se asigna en la API), sin duplicados (UUID y huella, probado con reenvíos a la vez) y sin rechazos por FAD09e.
- El dueño tiene una serie provisional sin saltos por celular, que la API guarda: si se borra una venta del teléfono, el salto se ve en «Ventas sin internet».

**Se pierde, como riesgo aceptado por Inge (pendiente de validación con un contador):**

- La factura nace cuando vuelve la señal, no en el momento de la venta. Si la desconexión cruza la medianoche o el fin de mes, la factura cae en otro día o en otro periodo de IVA. El art. 615 del ET pide expedir la factura en la operación; para la falla propia, la norma prevé la contingencia (3).
- Si el celular se pierde o la app se borra antes de volver la señal, esas ventas se pierden. El aviso «N ventas guardadas sin internet» y el salto en «Ventas sin internet» lo hacen visible.
- Solo la persona que cobró manda sus ventas. Si no vuelve a entrar en ese celular, quedan esperando (hallazgo B7, aceptado).
- El cliente se lleva un recibo provisional; la factura le llega después (correo de HU-06.08 si tiene correo).

**Para después:**

- Cuando exista el cambio de precio, la venta en espera debe respetar el precio cobrado.
- Bajar el catálogo completo para vender sin señal necesita paginar `GET /productos` (hallazgo B4, mitigado sumando cada búsqueda).
- Una hora del celular más confiable (última hora del servidor más el tiempo monotónico del sistema).
- Cuando exista el inventario (EP-11), descontará al llegar.

**Para revertir:** sin `sinConexion` la API se comporta como antes, y la tabla nueva solo se lee para mostrar el provisional. En la app, basta con no pasar el sincronizador a «Vender».
