# Plan de implementación — Fases 6 y 7: facturación electrónica con Factus

Fases 6 (**Factus en pruebas**) y 7 (**Factus en producción, notas crédito y débito**) de
[`contabilidad.md`](contabilidad.md) (secciones 1, 4, 5 y 12), en un solo plan. **Borrador del 22 de diciembre de
2026**, para revisar antes de escribir código. Las preguntas están al final; las decisiones marcadas como
*propuesta* dependen de esas respuestas.

La API de Factus se revisó en <https://developers.factus.com.co/> (versión 2). Lo que el plan da por hecho de Factus
se confirma en el **paso 1** con el sandbox, antes de construir encima.

## Qué entrega

**Fase 6 (sandbox):**

1. **Conexiones de Factus** por cuenta (credenciales cifradas, ambiente *pruebas* o *producción*) y, por sucursal,
   qué conexión usa y qué **rangos de numeración** (factura, nota crédito y nota débito), traídos de Factus.
2. **Factura desde pedidos**: uno o **varios pedidos confirmados del mismo cliente y sucursal**, completos o **una
   parte** (cantidad por línea, sin pasar de lo pendiente). El bono va como descuento antes del IVA, en proporción.
3. **Factura desde una venta de mostrador** (botón *Facturar* en el mini recibo), con el cliente o a consumidor
   final.
4. **Factura de conceptos libres** (fletes, servicios), sin inventario (*propuesta*, pregunta 3).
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
retenciones en la fuente (pregunta 9), documento equivalente POS, eventos RADIAN (acuse y aceptación) y nómina.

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
2. **La unidad del producto es texto libre** (`unidad_venta`: "unidad", "caja", "metro"…), y la DIAN pide un código
   (`94` unidad, `MTR` metro…). Hace falta un **código de unidad DIAN** por producto, con `94` por defecto
   (pregunta 2).
3. **No hay cola de trabajos.** River está elegido en el stack pero no instalado. La reconsulta de facturas
   `enviando` necesita un trabajo en segundo plano (D9).
4. **Devolver saldo a favor no pasa por la caja.** La devolución de saldo a favor de la fase 3 no registra la salida
   del dinero en la caja (se nos pasó en la fase 5). La nota crédito la va a usar más, así que se corrige aquí: en
   efectivo sale del turno abierto; por transferencia, de la cuenta.
5. **Consumidor final**: la DIAN usa un identificador genérico (`222222222222`, cédula). Se confirma en el sandbox
   cómo lo recibe Factus.

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | **Conexión Factus = un emisor (un NIT).** Una cuenta registra una o varias conexiones (una por NIT) con ambiente *pruebas* o *producción*. Cada **sucursal** elige su conexión y sus tres rangos (factura, nota crédito, nota débito). | En Factus cada cuenta es una empresa. Así una sucursal con NIT propio (por ejemplo, la de comida) usa otra conexión (pregunta 1). |
| D2 | **Credenciales cifradas** (`client_secret` y contraseña) con `AUTH_ENCRYPTION_KEY`; nunca vuelven al navegador ni a los registros. Al guardar se prueban y se traen los rangos. El token vive **en memoria** por conexión (con candado) y se renueva solo. | `contabilidad.md`, sección 12. Un token en memoria no se filtra por la base de datos. |
| D3 | **Interfaz `Facturador`** en Go (`Rangos`, `EmitirFactura`, `EmitirNota`, `Consultar`, `Borrar`, `DescargarPDF`, `DescargarXML`) con la implementación **Factus** y una **falsa** para las pruebas. Solo la API llama a Factus; la CSP no cambia. | Cambiar de proveedor sin tocar el resto; probar sin depender del sandbox. |
| D4 | **La factura copia** el cliente, las líneas y los totales al emitirse, como la guía. Una validada **no se edita ni se borra**: se corrige con notas. | `contabilidad.md`, sección 4. |
| D5 | **Código de referencia = nuestro id** (`F-{id}`, `NC-{id}`, `ND-{id}`). El mismo código en cada reintento: Factus devuelve el documento existente en vez de duplicarlo. | Idempotencia que ofrece Factus. |
| D6 | **Facturar no toca la cartera ni la caja.** La cuenta por cobrar nació del pedido (fase 3) y el cobro de contado ya entró a la caja (fase 5). La factura toma de ahí la forma de pago: crédito con el vencimiento de la cuenta; contado con los medios del cobro (o los que se elijan si aún no se cobró). | No duplicar deudas ni dinero. Hay ventas que no se facturan. |
| D7 | **Pendiente por facturar por línea**: lo pedido menos lo facturado en facturas `enviando` o `validada`. Varios pedidos en una factura solo si son del **mismo cliente y sucursal**. El bono de una factura parcial es la parte proporcional del descuento de la línea (que, facturada completa, suma exacto el de la línea). | `contabilidad.md`, sección 4. |
| D8 | **Venta de mostrador → factura**: una factura por venta, con lo no devuelto; contado con los medios de la venta. *Propuesta*: si la venta está facturada, una devolución en el mostrador **emite la nota crédito** sola (concepto 1). | Respuesta de la fase 5 (devoluciones) y la regla de que lo facturado se corrige con notas. Pregunta 7. |
| D9 | **Trabajo en segundo plano** sin dependencia nueva: un *ticker* en el proceso de la API, cada minuto, toma los documentos `enviando` con `FOR UPDATE SKIP LOCKED` y los reconsulta (reenviar con el mismo código de referencia es seguro). River llega cuando lleguen los avisos por WhatsApp. | Simple para el piloto; sirve con una o varias instancias. |
| D10 | **Rechazada**: se guardan los mensajes de la DIAN; se corrige (por lo general los datos fiscales del cliente) y se **reintenta** el mismo documento. Una rechazada no cuenta como facturado. 409 (pendiente sin validar en Factus): se borra allá y se reenvía. | `contabilidad.md`, sección 4. |
| D11 | **Nota crédito** sobre una factura validada de la misma sucursal: (1) devolución parcial por línea y cantidad, (2) anulación, (3) rebaja o descuento por valor, (4) ajuste de precio. En (1) y (2) **el producto vuelve al inventario** (movimiento `devolucion` con el aviso) y **el bono ganado con lo devuelto se descuenta** de la billetera hasta donde alcance el saldo. El valor de la nota **baja la cuenta por cobrar** del pedido; lo que sobre (o todo, si era de contado o ya estaba pagada) queda como **saldo a favor**, que se puede devolver en dinero (por la caja). | `contabilidad.md`, sección 5. |
| D12 | **Nota débito** (2 gastos por cobrar, 3 cambio del valor, 4 otros): a crédito **sube la cuenta por cobrar** del pedido. *Propuesta*: de contado, se cobra en el momento y entra a la caja. El concepto 1 (intereses) queda para la fase 10. | Pregunta 6. |
| D13 | **Prueba y producción no se mezclan**: cada documento guarda el ambiente; los de pruebas llevan una marca visible "PRUEBA", no aparecen en la tienda ni cuentan en la cartera ni en los informes. Pasar una sucursal a producción pide confirmación del dueño y queda en la auditoría. | Fase 7. |
| D14 | **Permisos**: módulo nuevo *Facturación* (grupo Finanzas): `facturacion:ver` y `facturacion:gestionar` (emitir, reintentar, notas). Las **conexiones** las maneja solo el dueño. El perfil de partida *Contador* gana *Facturación* (pregunta 8). | Esquema de módulos y grupos. |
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
- **Configuración → Facturación** (dueño): conexiones y, por sucursal, conexión, rangos y ambiente.
- **Productos**: unidad DIAN.
- **Tienda**: "Factura FE-123" con *Descargar PDF* en *Mis pedidos*.

## 4. Orden de trabajo

**Fase 6**

1. **Prueba en el sandbox** (sin interfaz): autenticación, rangos, una factura con descuento e IVA de 0, 5 y 19 %,
   consumidor final, una con dos medios de pago, reintento con el mismo código, el 409 y un 422. Se mide si los totales
   de Factus coinciden con `CalcularTotales` (hallazgo 1). Las credenciales del sandbox van en `.env` (nunca en el
   repositorio).
2. **Base de datos**: `00015_facturacion.sql` y sqlc.
3. **`Facturador`**: cliente de Factus (token, límite de 80 por minuto, reintentos ante 429 y caídas) y el falso.
4. **Conexiones y configuración** por sucursal (credenciales cifradas, rangos).
5. **Emitir facturas** desde pedidos, mostrador y conceptos; vista previa; estados; reintento; trabajo de reconsulta;
   PDF y XML. Unidad DIAN en productos.
6. **Panel y tienda** de la fase 6.

**Fase 7**

7. **Corregir la devolución de saldo a favor** para que pase por la caja (hallazgo 4).
8. **Notas crédito** con sus efectos (inventario, bono, cartera, saldo a favor) y la nota automática del mostrador.
9. **Notas débito**.
10. **Producción**: conexión de producción, salvaguardas (D13) y una primera factura real acompañada.
11. **Docs**: `contabilidad.md`, `AGENTS.md`, `auth.md`, `scope.md` y `seguridad.md` (credenciales de terceros).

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
