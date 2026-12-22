# Plan de implementación — Fases 6 y 7: facturación electrónica con Factus

Fases 6 (**Factus en pruebas**) y 7 (**Factus en producción, notas crédito y débito**) de
[`contabilidad.md`](contabilidad.md) (secciones 1, 4, 5 y 12), en un solo plan. Plan del 22 de diciembre de 2026, con
las respuestas del desarrollador incorporadas (al final). **Implementada el 22 de diciembre de 2026** contra un
Factus falso; falta la prueba con el sandbox real (paso 1), que se hace desde **Integraciones** con las credenciales
de la distribuidora. Lo que queda por confirmar está al final del orden de trabajo.

La API de Factus se revisó en <https://developers.factus.com.co/> (versión 2). Lo que el plan da por hecho de Factus
se confirma en el **paso 1** con el sandbox, antes de construir encima.

## Qué entrega

**Fase 6 (sandbox):**

1. **Integraciones → Factus**: el dueño pone las credenciales, elige la versión de la API (v2) y el ambiente
   (sandbox o producción), prueba la conexión y consulta los rangos. **Conexiones** por cuenta (credenciales cifradas, ambiente *pruebas* o *producción*) y, por sucursal,
   qué conexión usa y qué **rangos de numeración** (factura, nota crédito y nota débito), traídos de Factus.
2. **Factura desde pedidos**: uno o **varios pedidos confirmados del mismo cliente y sucursal**, completos o **una
   parte** (cantidad por línea, sin pasar de lo pendiente). El bono va como descuento antes del IVA, en proporción.
3. **Factura desde una venta de mostrador** (botón *Facturar* en el mini recibo), siempre con el cliente: si no
   existe, se crea desde ahí.
4. **Factura directa**: productos del catálogo de la sucursal (descuentan stock) y conceptos libres (fletes,
   servicios), de contado (entra a la caja) o a crédito (nace la cuenta por cobrar de la factura).
5. Estados `enviando → validada | rechazada`, con los mensajes de la DIAN; reintento seguro (mismo código de
   referencia); un trabajo que reconsulta las que quedaron en `enviando`.
6. **PDF y XML** guardados en el almacenamiento privado; la ferretería ve y descarga su factura en *Mis pedidos*.

**Fase 7 (producción):**

7. **Notas crédito**: devolución parcial (por línea y cantidad), anulación, rebaja o descuento y ajuste de precio,
   con sus efectos: el producto **vuelve al inventario**, el **bono** de lo devuelto se descuenta, la **cuenta por
   cobrar baja** o queda **saldo a favor**.
8. **Notas débito**: gastos por cobrar (fletes), cambio de valor y otros; a crédito **suben la cuenta por cobrar**.
   (Los intereses de mora usan esta nota en la fase 10.)
9. **Paso a producción**: la conexión de producción, con su resolución de la DIAN, y las salvaguardas para no
   mezclar documentos de prueba con los reales.

**No entra**: documento soporte y su nota de ajuste (fase 8), informes (fase 9), intereses de mora (fase 10),
retenciones en la fuente (respuesta 9: después), documento equivalente POS, eventos RADIAN (acuse y aceptación) y nómina.

## Lo que ya existe y se reutiliza

- **Totales** (`pedidos.CalcularTotales`): IVA por línea redondeado y el bono repartido por línea (`Lineas`, fase 4).
- **Datos fiscales del cliente** (fase 2): tipo de documento con los códigos de la DIAN (13, 22, 31, 41, 42, 47, 48),
  DV calculado, tipo de persona, responsabilidades (`R-99-PN`, `O-13`…), tributo (`01`/`ZZ`), municipio DANE y
  correo de facturación. **Faltar datos no bloquea pedidos, pero sí facturar.**
- **Cifrado** (`platform/cifrado`, con `AUTH_ENCRYPTION_KEY`), el mismo de los secretos del 2FA.
- **Cartera** (fase 3): la cuenta por cobrar nace del **pedido**, no de la factura; los movimientos de cartera y de
  saldo a favor son de solo inserción.
- **Caja** (fase 5): `caja.Registrar` para todo dinero que entra o sale; **almacenamiento privado** de archivos.
- **Mostrador** (fase 5): la venta ya copia líneas, precios, IVA y pagos.
- **Bonos**: el bono ganado por pedido y la billetera por sucursal.

## Lo que se sabe de Factus (a confirmar en el paso 1)

| Tema | Factus (API v2) |
|---|---|
| Autenticación | OAuth2 *password grant* en `/oauth/token` (`client_id`, `client_secret`, `username`, `password`). Token de 1 hora; `refresh_token` para renovarlo. |
| Ambientes | Sandbox `https://api-sandbox.factus.com.co`, producción `https://api.factus.com.co`. |
| Rangos | `GET /v2/numbering-ranges` (prefijo, desde, hasta, actual, resolución, vigencia, activo). |
| Factura | `POST /v2/bills/validate`: cliente, ítems (precio **sin IVA ni descuento**, `discount_amount`, impuestos por ítem), `payment_details` (forma `1` contado / `2` crédito con `due_date`, medio `10` efectivo, `47` transferencia…). Responde número, **CUFE**, QR, `public_url`, totales y advertencias de la DIAN. |
| Idempotencia | Un `reference_code` ya procesado **devuelve la factura existente**: el reintento no duplica. **409** = hay una factura pendiente sin validar: se borra (`DELETE /v2/bills/{número}`) y se reenvía. **422** = datos inválidos. |
| Documentos | `GET /v2/bills/{número}/download-pdf` y `download-xml` (en base64). |
| Notas | `POST /v2/credit-notes/validate` y `/v2/debit-notes/validate`, con `bill_number`, `correction_concept_code` (crédito: 1 devolución parcial, 2 anulación, 3 rebaja, 4 ajuste de precio; débito: 1 intereses, 2 gastos por cobrar, 3 cambio del valor, 4 otros). La factura debe estar validada. |
| Límite | 80 peticiones por minuto por usuario; 429 con `Retry-After`. |
| Redondeo | `cash_rounding_amount` (±500) concilia la diferencia entre los pagos y el total. |

## Hallazgos (a resolver antes o durante la fase)

1. **Factus calcula el IVA por su cuenta.** Nuestro total (IVA por línea redondeado, bono repartido) puede diferir en
   pesos del de Factus. El paso 1 lo mide en el sandbox. Si difiere: se manda `cash_rounding_amount` y la factura
   guarda **los dos totales**; la cuenta por cobrar sigue siendo la del pedido (fase 3) y la diferencia se muestra.
2. **La unidad del producto es texto libre** (`unidad_venta`: "unidad", "caja", "metro"…), y la DIAN pide un código.
   Se agrega la **unidad DIAN** por producto, de la lista completa de Factus (18 unidades: `94` unidad, `BX` caja,
   `MTR` metro, `GLL` galón, `KGM` kilogramo…), con `94` por defecto.
3. **No hay cola de trabajos.** River está elegido en el stack pero no instalado. La reconsulta de facturas
   `enviando` necesita un trabajo en segundo plano (D9).
4. **Devolver saldo a favor no pasa por la caja.** La devolución de saldo a favor de la fase 3 no registra la salida
   del dinero en la caja (se nos pasó en la fase 5). La nota crédito la va a usar más, así que se corrige aquí: en
   efectivo sale del turno abierto; por transferencia, de la cuenta.
5. **La cuenta por cobrar solo nace de un pedido o del saldo inicial.** La factura directa a crédito y la nota débito
   de contado (respuestas 3 y 6) necesitan que nazca también de un **documento electrónico**.

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | **Conexión Factus = un emisor (un NIT).** Una cuenta registra una o varias conexiones en *Integraciones* (versión v2, ambiente *sandbox* o *producción*). Cada **sucursal** elige su conexión y sus tres rangos: varias sucursales pueden **compartir** una conexión (mismo NIT) o tener la suya. | Respuestas 1 y 10. En Factus cada cuenta es una empresa. |
| D2 | **Credenciales cifradas** (`client_secret` y contraseña) con `AUTH_ENCRYPTION_KEY`; nunca vuelven al navegador ni a los registros. Al guardar se prueban y se traen los rangos. El token vive **en memoria** por conexión (con candado) y se renueva solo. | `contabilidad.md`, sección 12. Un token en memoria no se filtra por la base de datos. |
| D3 | **Interfaz `Facturador`** en Go (`Rangos`, `EmitirFactura`, `EmitirNota`, `Consultar`, `Borrar`, `DescargarPDF`, `DescargarXML`) con la implementación **Factus** y una **falsa** para las pruebas. Solo la API llama a Factus; la CSP no cambia. | Cambiar de proveedor sin tocar el resto; probar sin depender del sandbox. |
| D4 | **La factura copia** el cliente, las líneas y los totales al emitirse, como la guía. Una validada **no se edita ni se borra**: se corrige con notas. | `contabilidad.md`, sección 4. |
| D5 | **Código de referencia = nuestro id** (`F-{id}`, `NC-{id}`, `ND-{id}`). El mismo código en cada reintento: Factus devuelve el documento existente en vez de duplicarlo. | Idempotencia que ofrece Factus. |
| D6 | **Facturar no toca la cartera ni la caja.** La cuenta por cobrar nació del pedido (fase 3) y el cobro de contado ya entró a la caja (fase 5). La factura toma de ahí la forma de pago: crédito con el vencimiento de la cuenta; contado con los medios del cobro (o los que se elijan si aún no se cobró). | No duplicar deudas ni dinero. Hay ventas que no se facturan. |
| D7 | **Pendiente por facturar por línea**: lo pedido menos lo facturado en facturas `enviando` o `validada`. Varios pedidos en una factura solo si son del **mismo cliente y sucursal**. El bono de una factura parcial es la parte proporcional del descuento de la línea (que, facturada completa, suma exacto el de la línea). | `contabilidad.md`, sección 4. |
| D8 | **Venta de mostrador → factura**: una factura por venta, con lo no devuelto; contado con los medios de la venta; **siempre con cliente** (si no existe, se crea desde ahí). Si la venta ya está facturada, una devolución en el mostrador **no** emite la nota sola: deja un **aviso visible** ("Esta venta está facturada: emite la nota crédito") en la venta, en la factura y en Facturación. | Respuestas 4 y 7. |
| D8b | **Factura directa** (sin pedido ni mostrador): productos de la sucursal (descuentan el stock, como el mostrador) y conceptos libres. De contado, el cobro entra a la caja (exige la caja abierta si es en efectivo). A crédito nace la **cuenta por cobrar de la factura** (vence en la fecha de la factura + el plazo). | Respuesta 3. |
| D8c | **Cuándo se factura un pedido**: a mano, cuando se quiera desde que está confirmado. Al **entregarlo**, el panel ofrece *Facturar ahora*. | Respuesta 5. |
| D9 | **Trabajo en segundo plano** sin dependencia nueva: un *ticker* en el proceso de la API, cada minuto, toma los documentos `enviando` con `FOR UPDATE SKIP LOCKED` y los reconsulta (reenviar con el mismo código de referencia es seguro). River llega cuando lleguen los avisos por WhatsApp. | Simple para el piloto; sirve con una o varias instancias. |
| D10 | **Rechazada**: se guardan los mensajes de la DIAN; se corrige (por lo general los datos fiscales del cliente) y se **reintenta** el mismo documento. Una rechazada no cuenta como facturado. 409 (pendiente sin validar en Factus): se borra allá y se reenvía. | `contabilidad.md`, sección 4. |
| D11 | **Nota crédito** sobre una factura validada de la misma sucursal: (1) devolución parcial por línea y cantidad, (2) anulación, (3) rebaja o descuento por valor, (4) ajuste de precio. En (1) y (2) **el producto vuelve al inventario** (movimiento `devolucion` con el aviso) y **el bono ganado con lo devuelto se descuenta** de la billetera hasta donde alcance el saldo. El valor de la nota **baja la cuenta por cobrar** del pedido; lo que sobre (o todo, si era de contado o ya estaba pagada) queda como **saldo a favor**, que se puede devolver en dinero (por la caja). | `contabilidad.md`, sección 5. |
| D12 | **Nota débito** (2 gastos por cobrar, 3 cambio del valor, 4 otros): **siempre cuenta por cobrar**. A crédito sube la de la venta; de contado nace una cuenta por cobrar de la nota. El concepto 1 (intereses) queda para la fase 10. | Respuesta 6. |
| D13 | **Prueba y producción no se mezclan**: cada documento guarda el ambiente; los de pruebas llevan una marca visible "PRUEBA", no aparecen en la tienda ni cuentan en la cartera ni en los informes. Pasar una sucursal a producción pide confirmación del dueño y queda en la auditoría. | Fase 7. |
| D14 | **Permisos**: módulo nuevo *Facturación* (grupo Finanzas): `facturacion:ver` y `facturacion:gestionar` (emitir, reintentar, notas). **Integraciones** (conexiones) las maneja solo el dueño. Los perfiles de partida *Contador* y *Cajero* ganan *Facturación* completa. | Respuesta 8. |
| D15 | **Correo**: Factus envía la factura al **correo de facturación** del cliente (`send_email`). La tienda muestra la factura en *Mis pedidos*, con el PDF guardado. | `contabilidad.md`, sección 4. |

## 1. Base de datos (`00015_facturacion.sql`)

```
conexiones_factus
  id, proveedor_id, nombre, ambiente (pruebas | produccion), nit, razon_social (los de la empresa en Factus)
  client_id, client_secret_cifrado, usuario, password_cifrado, activa, creado_por/en
sucursales: + conexion_factus_id, rango_factura_id, rango_nota_credito_id, rango_nota_debito_id
            (ids de Factus) y sus prefijos (copia, para mostrarlos)
productos: + unidad_dian text NOT NULL DEFAULT '94'

documentos_electronicos  (factura, nota crédito o nota débito)
  id, proveedor_id, sucursal_id, conexion_id, ambiente, tipo (factura | nota_credito | nota_debito)
  referencia (F-{id}…, UNIQUE), estado (enviando | validada | rechazada), intentos, proximo_intento_en
  factura_id (de una nota), concepto (de una nota), origen (pedido | mostrador | concepto)
  cliente_id NULL (consumidor final), cliente jsonb (copia)
  forma_pago, vence_en, pagos jsonb
  subtotal, descuento, iva, total, total_factus (el que devolvió Factus)
  numero, cufe (o CUDE), qr, url_publica, validado_en, errores_dian jsonb, ultimo_error
  pdf, xml (claves en el almacenamiento privado)
  creado_por, creado_en

detalle_documento_electronico
  documento_id, detalle_pedido_id NULL, detalle_venta_mostrador_id NULL, producto_id NULL
  codigo, nombre, unidad_dian, cantidad, precio (sin IVA), descuento, iva_pct, base, iva, total

documento_pedidos  (qué pedidos cubre una factura; varios del mismo cliente y sucursal)
ventas_mostrador: + factura_id

movimientos_cartera: tipos 'nota_credito' (−) y 'nota_debito' (+), con documento_id
movimientos_saldo_favor: tipo 'nota_credito' (+)
tipo_movimiento_billetera: + 'reversion_devolucion'
consecutivos: no (la numeración la da el rango de la DIAN en Factus)
perfiles_permiso: el CHECK admite 'facturacion:ver' y 'facturacion:gestionar'; el perfil Contador los gana si
nadie lo editó
```

## 2. API

| Ruta | Permiso | Qué hace |
|---|---|---|
| `GET/POST/PUT /facturacion/conexiones` | dueño | Conexiones (sin secretos en la respuesta). Al guardar, prueba y trae los rangos. |
| `GET /facturacion/conexiones/{id}/rangos` | dueño | Los rangos vigentes de Factus. |
| `PUT /sucursales/{id}/facturacion` | dueño | Conexión y rangos de la sucursal; pasar a producción pide confirmar. |
| `GET /facturacion/pendientes?cliente=&q=` | `facturacion:ver` | Pedidos confirmados con lo pendiente por facturar, por cliente. |
| `POST /facturacion/vista-previa` | `facturacion:gestionar` | Líneas, bono proporcional, totales, forma de pago y lo que le falta al cliente. Sin enviar nada. |
| `POST /facturacion/facturas` | `facturacion:gestionar` | `{pedidos: [{detalle_id, cantidad}], …}`, `{venta_mostrador_id}` o `{conceptos: […]}`. Emite. |
| `GET /facturacion/documentos?tipo=&estado=` y `GET /facturacion/documentos/{id}` | `facturacion:ver` | Lista y detalle (con sus notas). |
| `POST /facturacion/documentos/{id}/reintentar` | `facturacion:gestionar` | Una rechazada, después de corregir. |
| `GET /facturacion/documentos/{id}/pdf` y `/xml` | `facturacion:ver` | El archivo guardado (privado). |
| `POST /facturacion/documentos/{id}/notas-credito` y `/notas-debito` | `facturacion:gestionar` | Fase 7. |
| Tienda: `GET /ferreteria/facturas/{id}/pdf` | ferretería | Solo las suyas y de producción. |

## 3. Pantallas

- **Facturación** (Finanzas): lista por estado (*Enviando*, *Validadas*, *Rechazadas*) y por tipo; marca "PRUEBA".
- **Nueva factura**: buscar cliente o pedido → pedidos con lo pendiente → elegir líneas y cantidades → **vista
  previa** (con lo que le falta al cliente y el enlace a su ficha) → **Emitir**.
- **Factura**: número, CUFE, QR, totales, forma de pago, pedidos que cubre, descargar PDF y XML, notas y los botones
  *Nota crédito* y *Nota débito* (fase 7). Rechazada: los mensajes de la DIAN y *Reintentar*.
- **Pedido**: lo facturado y lo pendiente por línea, y sus facturas.
- **Mini recibo**: *Facturar* (y "Facturada como FE-123").
- **Administración → Integraciones** (dueño): conexiones de Factus (versión v2, ambiente) y, por sucursal, conexión,
  rangos y ambiente.
- **Productos**: unidad DIAN.
- **Tienda**: "Factura FE-123" con *Descargar PDF* en *Mis pedidos*.

## 4. Orden de trabajo

**Fase 6**

1. ⏳ **Prueba en el sandbox**: pendiente de las credenciales reales. No va en `.env`: se conecta desde
   **Integraciones** (versión v2, ambiente sandbox) y el botón *Probar* consulta los rangos. Lo que hay que confirmar
   está en la lista de abajo.
2. ✅ **Base de datos**: `00015_facturacion.sql` y sqlc, probada arriba, abajo y arriba. Las 18 unidades de Factus en
   `unidades_dian` (los productos quedan en `94`, unidad). `conexiones_factus` con el secreto y la contraseña
   cifrados; por sucursal, la conexión y los tres rangos. `documentos_electronicos` (estados `enviando`, `validada`,
   `rechazada`, `descartada`), su detalle y su relación con los subpedidos. La cuenta por cobrar pasa a apuntar al
   documento (`documento_id`) y nace también de una factura directa o de una nota débito.
3. ✅ **`Facturador`** (`internal/facturacion/factus`): token OAuth en caché (se renueva antes de vencer), límite de 80
   por minuto con espera ante 429, tiempo máximo de 40 s, y errores tipados (no disponible, pendiente, credenciales,
   rechazo con los mensajes de la DIAN). El cuerpo v2 se arma en `Cuerpo` y tiene prueba unitaria. Para las pruebas de
   punta a punta hay un Factus falso fuera del repositorio.
4. ✅ **Integraciones**: conexiones (crear, editar, probar), rangos que devuelve Factus y configuración por sucursal.
   Pasar una sucursal a producción pide confirmarlo explícitamente y queda en la auditoría.
5. ✅ **Emitir facturas** desde pedidos (uno o varios del mismo cliente, sucursal y forma de pago, total o por
   cantidades), desde una venta de mostrador y **directas** (productos que descuentan stock y conceptos libres; de
   contado entran a la caja, a crédito crean la cuenta por cobrar al validarse). Vista previa sin efectos, con los
   datos fiscales que faltan. La referencia (`F-` + 12 hexadecimales) es estable entre reintentos, así que reenviar no
   duplica. Un trabajo cada minuto toma los documentos `enviando` (`SKIP LOCKED`) y reintenta; una rechazada se
   corrige y se reintenta, o se **descarta** (la directa devuelve el stock y la caja). PDF y XML se guardan en el
   almacenamiento privado. Unidad DIAN en productos (ficha e importación CSV).
6. ✅ **Panel y tienda**: *Facturación* (lista, documento con PDF, XML y enlace a la DIAN, nueva factura en modo
   pedidos o directa), tarjeta de facturación en el pedido (con "¿lo facturas ahora?" al entregarlo), bloque en la
   venta de mostrador e *Integraciones*. La tienda muestra en *Mis pedidos* las facturas **validadas de producción**
   con *Descargar PDF*; las de prueba nunca llegan a la ferretería.

**Fase 7**

7. ✅ **Devolución de saldo a favor por la caja** (hallazgo 4): sale del turno en efectivo o de una cuenta bancaria.
8. ✅ **Notas crédito** (conceptos 1 a 4) con sus efectos al validarse: inventario y bono del pedido, cuenta por
   cobrar que baja o saldo a favor. En el mostrador solo cubren lo devuelto: la devolución de una venta facturada
   queda con un **aviso de nota pendiente** y la nota se emite a mano (respuesta 7).
9. ✅ **Notas débito** (conceptos 2 a 4): suben la cuenta por cobrar o crean una, también si la factura era de contado
   (respuesta 6).
10. ⏳ **Producción**: la conexión de producción y las salvaguardas están hechas; falta la primera factura real
    acompañada, después del sandbox.
11. ✅ **Docs**: `contabilidad.md`, `AGENTS.md`, `auth.md`, `scope.md`, `seguridad.md` y `diseno.md`.

Pruebas: 57 de punta a punta contra el Factus falso (emitir, reintentar, 422, caída a mitad de camino, descartar,
parciales, notas y sus efectos, permisos, la tienda) y siguen pasando las de las fases anteriores (bonos, fase 2,
confirmar, recibos, permisos, tienda, guías, caja y mostrador).

**A confirmar con el sandbox real** (el código tolera variaciones, pero hay que verlo):

- Dónde viene anidada la respuesta de `validate` (número, CUFE, QR, enlace público).
- El código del medio de pago en las facturas a crédito y el `due_date`.
- Que `is_excluded` sea la forma correcta de mandar el IVA de 0 %.
- El formato de `municipality_code` (código DANE de 5 dígitos o el `id` de Factus).
- El borrado de una nota crédito o débito pendiente (409) con `destroy/reference`.
- Si los totales de Factus coinciden con los nuestros (`total_factus` se guarda para comparar; hallazgo 1).

## 5. Verificación

1. **Idempotencia**: reenviar el mismo documento no crea otro en Factus; una caída a mitad de camino termina
   `validada` por el trabajo de reconsulta.
2. **Totales**: los de la factura coinciden con el pedido (o la diferencia queda registrada); parcial + resto = total
   del pedido; el bono proporcional suma exacto el del pedido.
3. **Pendiente**: no se factura más de lo pedido; dos facturas simultáneas del mismo pedido no lo superan.
4. **Datos faltantes**: la vista previa dice qué falta; emitir sin ellos → 422 con el enlace a la ficha.
5. **Notas**: devolución parcial → stock, bono descontado (sin dejar la billetera negativa), cuenta por cobrar baja o
   saldo a favor; anulación → todo; nota débito a crédito → la cuenta sube.
6. **Secretos**: las credenciales no salen en ninguna respuesta, registro ni auditoría; cifradas en la base.
7. **Permisos**: otra cuenta u otra sucursal → 404; la ferretería solo descarga las suyas y nunca las de prueba.
8. **Prueba y producción**: los documentos de prueba no tocan la cartera, la tienda ni los informes.
9. Siguen pasando las pruebas de las fases anteriores.

## Riesgos

- **Diferencias de redondeo** entre nuestro cálculo y el de la DIAN (hallazgo 1): se miden en el paso 1.
- **Datos fiscales incompletos**: muchas ferreterías se registraron sin ellos. La vista previa los pide, pero el
  piloto puede atascarse en facturar; conviene completar los datos antes de producción.
- **Dependencia de Factus**: si no responde, el documento queda `enviando` y se reintenta; la venta no se detiene.
- **Credenciales de un tercero** en la base: cifradas, nunca en el navegador ni en los registros.
- **Producción por error**: una factura real no se borra. Por eso el paso a producción es explícito y auditado.

## Preguntas

1. **NIT por sucursal**: ¿todas las sucursales facturan con el mismo NIT, o la *Distribuidora de comida* (u otra)
   tiene uno propio (otra cuenta en Factus)?
2. **Unidades**: ¿qué unidades venden (unidad, caja, paquete, metro, galón, kilo, rollo…)? Con eso armo la lista de
   códigos DIAN; los productos quedan en "unidad" (`94`) hasta cambiarlos.
3. **Factura manual**: ¿basta con **conceptos libres** (fletes, servicios), o necesitan facturar productos sin pasar
   por un pedido o el mostrador?
4. **Mostrador**: ¿facturan a **consumidor final** cuando el cliente no da datos, o siempre piden los datos?
5. **Cuándo se factura un pedido**: ¿al confirmarlo, al despacharlo o al entregarlo? ¿Lo hace alguien a mano (botón)
   o quieren que salga solo en algún momento?
6. **Nota débito de contado**: ¿se cobra en el momento (entra a la caja) o queda como cuenta por cobrar?
7. **Devolución en el mostrador de una venta facturada**: ¿emitimos la nota crédito sola?
8. **Quién factura**: ¿el perfil *Contador* emite facturas y notas, o solo las ve? ¿Alguien más (el cajero, para el
   mostrador)?
9. **Retenciones**: ¿algún cliente les practica retención en la fuente, de IVA o de ICA en la factura? Si sí, entran
   en este plan; si no, quedan para después.
10. **Sandbox**: ¿la cuenta de pruebas tiene rangos de factura, nota crédito y nota débito? ¿Qué NIT y razón social
    tiene la empresa de prueba?

## Respuestas del desarrollador (22 de diciembre de 2026)

1. Cada sucursal elige: un NIT propio o compartido con todas o algunas (D1).
2. Todas las unidades de medida de Factus (hallazgo 2).
3. También se facturan productos sin pedido ni mostrador (D8b).
4. En el mostrador se piden los datos; si el cliente no existe, se crea desde ahí (D8).
5. Se factura al entregar, y se puede facturar antes si se quiere (D8c).
6. La nota débito de contado queda como cuenta por cobrar (D12).
7. La nota crédito de una devolución en el mostrador es manual, con un aviso visible (D8).
8. El Contador y el Cajero ven y emiten (D14).
9. Retenciones: después.
10. El sandbox tiene rangos para todo. Las credenciales se ponen en un módulo de **Integraciones** del panel, donde se
    elige la versión (v2) y el ambiente (sandbox o producción), y desde ahí se consulta.
