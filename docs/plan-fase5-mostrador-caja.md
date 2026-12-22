# Plan de implementación — Fase 5: mostrador y caja

Fase 5 de [`contabilidad.md`](contabilidad.md) (secciones 9 y 10). Plan del 22 de diciembre de 2026, con las
respuestas del desarrollador incorporadas (al final). **Hecha el 22 de diciembre de 2026** (los seis pasos, abajo).

## Qué entrega esta fase

1. **Venta de mostrador** (sección 9): pantalla rápida para vender en el punto de la sucursal (pensada para la
   *Ferretería*), con búsqueda por nombre o SKU, cantidades, total y medio de pago. Cliente opcional. Cada venta:
   - **descuenta el stock** de la sucursal;
   - registra el **ingreso** en la caja (efectivo) o en la cuenta bancaria (transferencia);
   - genera un **mini recibo interno** numerado (`VM-0001`), imprimible desde el navegador. No va a la DIAN.
2. **Caja** (sección 10): el efectivo de cada sucursal por **turnos** (abrir con una base, cerrar contando), con
   todo lo que entra y sale:
   - **Ingresos**: ventas de mostrador, recibos de caja (fase 3), cobro de pedidos de contado y otros ingresos con
     concepto.
   - **Egresos**: gastos, servicios, compras y pagos a proveedores, con categoría, deducible sí/no, soporte adjunto
     (foto o PDF), medio de pago y cuenta de salida.
   - **Cierre de caja**: ventas e ingresos por medio de pago, efectivo esperado contra contado y la diferencia.
3. **Saldos** por caja (efectivo) y por **cuenta bancaria**.

**No entra**:

- La conversión de una venta de mostrador en **factura electrónica** (fase 6, con Factus). El modelo deja la venta
  lista para eso.
- El **documento soporte** de una compra (fase 8): en esta fase el egreso guarda la factura del proveedor como
  adjunto. El documento soporte se enlazará al egreso cuando exista.
- Los **informes** de caja, egresos y recaudo con exportación (fase 9). Aquí solo el cierre y los saldos.
- El documento equivalente POS, el lector de código de barras y la impresora térmica (fuera de alcance).

## Lo que ya existe y se reutiliza

- **Totales** (`pedidos.CalcularTotales`): IVA por línea redondeado y descuento antes del IVA. La venta de mostrador
  usa la misma función: un solo cálculo en todo el sistema.
- **Consecutivos sin huecos** por sucursal (`consecutivos`) y **prefijo configurable** (como `RC` y `GD`).
- **Stock**: `stock.Registrar` con bloqueo `FOR UPDATE`, movimientos en `movimientos_stock` y costo promedio.
- **Cuentas bancarias** (fase 3), de la cuenta o de una sucursal. Los **recibos de caja** ya guardan el medio y la
  cuenta.
- **Clientes** de la sucursal (`proveedor_clientes`) con su documento, por si la venta lleva cliente.
- **Impresión** desde el navegador (`print:hidden`), como recibos y guías.
- **Grupos del menú**: *Mostrador* entra en **Ventas**, y *Caja* en **Finanzas** (`docs/diseno.md`).

## Hallazgos (cosas a resolver antes de construir)

1. **El stock nunca queda negativo** (`stock.Registrar` responde 422 "Solo hay N"). En el mostrador el producto está
   en la mano del cliente: si el sistema dice que no hay, el error es del inventario, no de la venta. Hay que decidir
   si se bloquea o se permite con aviso (pregunta 2).
2. **El cobro de los pedidos de contado no queda registrado en ningún lado.** La fase 3 dejó dicho que "el recaudo de
   contado se registra en Caja": hoy un pedido de contado se entrega y el dinero no aparece (pregunta 7).
3. **Los recibos de caja en efectivo de la fase 3 no tienen caja.** Desde esta fase deben entrar al turno abierto de
   su sucursal. Los ya registrados quedan como históricos, fuera de cualquier turno.
4. **Los archivos de hoy son públicos** (`internal/archivos`: solo imágenes, servidas con caché pública para las
   fotos de productos). El soporte de un egreso (una factura con NIT y valores) **no puede ser público**: hace falta
   un almacenamiento privado que exija sesión y permiso de la caja, y que acepte PDF.

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | La **venta de mostrador es un documento propio** (`ventas_mostrador` y sus líneas), no un pedido. Copia SKU, nombre, precio, IVA y descuento por línea, como `detalle_pedido`. | El pedido tiene negociación, estados y avisos que el mostrador no necesita. La facturación (fase 6) aceptará los dos orígenes. |
| D2 | **Numeración** `VM-0001` por sucursal, prefijo configurable (`VM` por defecto), sin huecos. | Igual que recibos y guías. |
| D3 | La venta **descuenta el stock al guardarse**, en la misma transacción, con un motivo nuevo `venta_mostrador`. Con stock insuficiente **deja vender**: la línea queda marcada *sin stock*, el movimiento lleva la nota "Vendido sin stock suficiente: descuadre de inventario" y el stock queda negativo hasta corregirlo con un conteo. | Respuesta 2. |
| D4 | **Precio**: el del producto **en la sucursal** que vende (la *Ferretería* tiene sus precios; los de la *Distribuidora* no se mezclan) más el IVA del producto. El cajero puede **negociar a la baja** en cada línea (nunca por encima del precio de la sucursal); la venta guarda el precio de lista y el cobrado. Un producto sin precio pide el precio al venderlo. | Respuesta 1. |
| D5 | **Cliente opcional**: sin cliente es *Consumidor final*. Con cliente, uno de la sucursal. **Sin bonos** en el mostrador: ni se ganan ni se usan. | Respuesta 5. Prepara la factura de la fase 6. |
| D6 | **Siempre de contado.** Pago en efectivo, transferencia (con la cuenta de entrada) o **los dos a la vez** ("pago total con dos medios"): se registran los dos pagos y deben sumar el total. En efectivo, el cajero escribe cuánto recibió y el sistema calcula las **vueltas**. | Respuestas 3 y 4. |
| D7 | **Anular una venta** con motivo, hasta **2 días** después, quien vende: devuelve todo el stock y saca el dinero (el efectivo, del turno abierto). Después de 2 días, solo **devolución**. **Devoluciones parciales** (algunas líneas o cantidades) en cualquier momento: el stock vuelve y el dinero sale de la caja o de la cuenta. | Respuesta 9. Las notas crédito (fase 7) llegarán cuando la venta esté facturada. |
| D8 | **Una caja por sucursal** (sin tabla de cajas: el turno es de la sucursal). | Respuesta 6. |
| D9 | **Turno**: se abre con una **base** (efectivo inicial) y se cierra **contando** el efectivo. El sistema muestra el esperado (base + entradas en efectivo − salidas en efectivo) y la **diferencia** (sobrante o faltante), con una nota obligatoria si no cuadra. Un turno cerrado no se edita. Vender en mostrador exige turno abierto. | Es el cierre de caja de la sección 9. |
| D10 | **Movimientos de caja de solo inserción** (`movimientos_caja`, con trigger como la cartera): cada entrada o salida dice su origen (venta, recibo, cobro de pedido, ingreso, egreso, anulación) y su medio. El **saldo nunca se guarda**: se suma. Las escrituras de una caja se serializan con `pg_advisory_xact_lock`. | Mismo patrón que la cartera: no hay saldos que se descuadren. |
| D11 | **Transferencias** no tocan el efectivo: suman o restan al **saldo de la cuenta bancaria**, que arranca con un **saldo inicial** a una fecha. | Sección 10: "saldo por caja y por cuenta bancaria". Pregunta 8. |
| D12 | **Recibos de caja en efectivo** (fase 3) entran al **turno abierto** de su sucursal. Sin turno abierto no se registra un pago en efectivo hasta abrir la caja (el de transferencia sí). Anular un recibo en efectivo saca el dinero del turno abierto. | Así todo el efectivo pasa por un turno y el cierre cuadra. |
| D12b | **Pedidos de contado**: al marcarlos *entregado* se piden los datos del cobro (efectivo, transferencia o los dos) y el dinero **entra a la caja** de la sucursal. | Respuesta 7. |
| D13 | **Egresos**, que **registra cualquiera** con Mostrador o Caja: sucursal, fecha, valor, medio (efectivo sale del turno; transferencia sale de una cuenta), **categoría** (de partida: arriendo, servicios públicos, transporte, nómina, compras de mercancía, pagos a proveedores, mantenimiento, papelería y aseo, impuestos y otros; se pueden **agregar** más), **deducible** sí/no, proveedor o beneficiario (texto, con NIT opcional), concepto y **soporte adjunto** (foto o PDF, privado). Se anulan con motivo; no se borran. | Sección 10. El documento soporte se enlaza en la fase 8. |
| D14 | **Otros ingresos** con concepto (por ejemplo, un préstamo de un socio o un reintegro), en efectivo o transferencia. | Sección 10. |
| D15 | **Permisos**: dos módulos nuevos. *Mostrador* (grupo Ventas): `mostrador:ver` y `mostrador:vender` (vender, anular, devolver, abrir y cerrar la caja, registrar egresos). *Caja* (grupo Finanzas): `caja:ver` (movimientos, turnos, saldos y soportes) y `caja:gestionar` (todo lo anterior más otros ingresos, traslados al banco, categorías, saldos iniciales y anular egresos e ingresos). El perfil de partida **Cajero** gana los dos, solo si nadie lo editó (como en las fases 3 y 4). | Mismo esquema de módulos y grupos. |
| D16 | **Mini recibo** (se imprime **solo si el cliente lo pide**) imprimible desde el navegador (media carta o tirilla en una hoja), con sucursal, número, fecha, cajero, líneas, totales con IVA, medio de pago, vueltas y "Documento interno, no es factura". | Sección 9 y la decisión de no usar impresora térmica. |

| D17 | **Traslados** entre la caja y una cuenta (consignar el efectivo o retirarlo): dos movimientos, uno en cada lado. | Sin esto el saldo del efectivo y el del banco no cuadran nunca. |

## 1. Base de datos (`00014_mostrador_caja.sql`)

```
sucursales: + prefijo_venta text NOT NULL DEFAULT 'VM' (mismo CHECK que los otros prefijos)
consecutivos: el CHECK de tipo admite 'venta_mostrador'
productos: sin el CHECK stock >= 0 (D3); stock.Registrar sigue sin dejarlo negativo
motivo_movimiento_stock: + 'venta_mostrador'; movimientos_stock: + venta_mostrador_id

turnos_caja  (una caja por sucursal: el turno es de la sucursal)
  id, proveedor_id, sucursal_id, base, abierto_por/en
  cerrado_por/en, esperado (copia del cálculo al cerrar), contado, nota_cierre
  UNIQUE parcial: un turno abierto por sucursal

ventas_mostrador
  id, proveedor_id, sucursal_id, turno_id, prefijo, numero (UNIQUE por sucursal), cliente_id NULL
  subtotal, descuento (lo negociado, informativo), iva, total, efectivo_recibido (vueltas), notas, anulación
detalle_venta_mostrador
  venta_id, producto_id, sku, nombre, unidad, cantidad, precio_lista, precio (≤ lista), iva_pct, base, iva, total,
  sin_stock
devoluciones_mostrador / detalle_devolucion_mostrador
  la venta, el total devuelto, el motivo y las líneas con su cantidad y total

movimientos_caja  (solo inserción, trigger)
  proveedor_id, sucursal_id, medio, turno_id, cuenta_bancaria_id, valor (+ entra, − sale), origen, fecha
  venta_id / devolucion_id / recibo_id / subpedido_id / ingreso_id / egreso_id / traslado_id
  CHECK: efectivo lleva turno y no cuenta; transferencia lleva cuenta; cada origen su documento y su signo
  UNIQUE parcial: un saldo inicial por cuenta bancaria
  (los pagos de una venta o de un pedido son sus movimientos: no hay tabla de pagos aparte)

categorias_egreso  (las diez de partida por cuenta; se agregan más)
egresos            (categoría, deducible, beneficiario, concepto, adjunto privado, anulación)
ingresos_caja      (concepto, anulación)
traslados_caja     (consignación o retiro entre la caja y una cuenta)

perfiles_permiso: el CHECK admite 'mostrador:ver', 'mostrador:vender', 'caja:ver' y 'caja:gestionar'; el perfil
Cajero gana Mostrador completo y Caja (ver), y el Contador, los dos para ver, si nadie los editó
```

## 2. API

### Mostrador (`internal/mostrador`, permiso `mostrador:vender`)

| Ruta | Qué hace |
|---|---|
| `GET /mostrador/productos?q=` | Búsqueda rápida por nombre o SKU de la sucursal, con precio, IVA y stock. |
| `POST /mostrador/ventas` | `{sucursal, cliente_id?, lineas[{producto_id, cantidad, precio?, descuento?}], pagos[{medio, cuenta?, valor, recibido?}]}`. Exige turno abierto. En una transacción: numera, calcula con `CalcularTotales`, descuenta stock y registra los movimientos de caja. 422 si los pagos no suman el total. |
| `GET /mostrador/ventas?turno=&fecha=` y `GET /mostrador/ventas/{id}` | Lista y mini recibo. |
| `POST /mostrador/ventas/{id}/anular` | Con motivo (D7). |

### Caja (`internal/caja`, permisos `caja:ver` / `caja:gestionar`)

| Ruta | Qué hace |
|---|---|
| `GET /caja?sucursal=` | Turno abierto (o el último cerrado), sus totales por medio y origen, y saldos de caja y cuentas. |
| `POST /caja/turnos` y `POST /caja/turnos/{id}/cerrar` | Abrir con base; cerrar con lo contado y la nota. |
| `POST /caja/traslados` | Consignar o retirar entre la caja y una cuenta (D17). |
| `GET /caja/turnos/{id}` | El cierre, imprimible. |
| `GET /caja/movimientos?desde=&hasta=&medio=&origen=` | Todo lo que entró y salió, paginado. |
| `POST /caja/egresos`, `POST /caja/egresos/{id}/anular` | Egreso con adjunto privado (multipart). |
| `POST /caja/ingresos`, `POST /caja/ingresos/{id}/anular` | Otros ingresos. |
| `GET/PUT /caja/categorias` | Categorías de egreso de la cuenta. |
| `PUT /caja/cuentas/{id}/saldo-inicial` | Saldo inicial a una fecha (D11), una vez por cuenta. |
| `GET /caja/egresos/{id}/soporte` | El soporte, solo con sesión y `caja:ver` en esa sucursal. |

### Cambios en lo que existe

- **Recibos de caja** (fase 3): el de efectivo registra su movimiento en el turno abierto; su anulación, el
  contrario (D12).
- **Pedidos de contado**: según la pregunta 7.
- **Sucursales**: `prefijo_venta`. Al crear una sucursal se crea su caja.
- **Auditoría**: `venta_mostrador`, `venta_mostrador_anulada`, `turno_abierto`, `turno_cerrado` (con la diferencia),
  `egreso_creado`, `egreso_anulado`, `ingreso_creado`, `ingreso_anulado` y `saldo_inicial_cuenta`.

## 3. Pantallas (panel)

- **Mostrador** (Ventas): a pantalla completa y pensado para el teclado. Buscador arriba (Enter agrega), líneas con
  cantidad y descuento, total grande, botón **Cobrar** que abre el pago (efectivo con vueltas, transferencia con
  cuenta, o mixto) y al guardar muestra el mini recibo para imprimir. Si la caja está cerrada: "Abre la caja para
  vender". Funciona en una tableta.
- **Caja** (Finanzas): el turno de hoy (base, entradas y salidas por medio y origen, efectivo esperado), botones
  *Registrar egreso*, *Registrar ingreso* y *Cerrar caja*; turnos anteriores con su diferencia; saldos de caja y
  cuentas; movimientos con filtros.
- **Egreso**: formulario con categoría, deducible, beneficiario, medio y foto o PDF del soporte (la cámara del
  celular sirve).
- **Cierre**: contar el efectivo (con ayuda por denominación, opcional), ver la diferencia y confirmar; queda un
  comprobante imprimible.
- **Sucursales**: prefijo de las ventas de mostrador, junto a los de recibos y guías.
- **Cuentas bancarias**: saldo inicial.

## 4. Orden de trabajo

1. ✅ **Base de datos**: `00014_mostrador_caja.sql` y sqlc. Probada arriba, abajo y arriba sobre la semilla. Las
   categorías de partida se crean para las cuentas que existen y al registrar una cuenta nueva.
2. ✅ **Almacenamiento privado** (`archivos.Privado`, `SOPORTES_DIR`): foto o PDF de hasta 10 MB, tipo por el
   contenido, nombre opaco, permisos 0600, sin caché; las fotos se ven y los PDF se descargan. La API no arranca si
   la carpeta queda dentro de la de fotos públicas.
3. ✅ **API de caja** (`internal/caja`): turnos, resumen, movimientos, egresos con soporte, otros ingresos,
   traslados, categorías y saldos iniciales. `caja.Registrar` es la única entrada al registro: los **recibos** de la
   cartera (efectivo al turno, con la caja abierta) y el **cobro de los pedidos de contado** al entregarlos (`pagos`
   en `POST /pedidos/{id}/estado`) pasan por ahí. El día en Colombia pasó a `platform/fecha` (caja no puede
   importar cartera). Pruebas: 65 de punta a punta y siguen pasando bonos, fase 2, confirmar, recibos, permisos,
   tienda y guías (ajustadas para abrir la caja y cobrar al entregar).
4. ✅ **API de mostrador** (`internal/mostrador`): búsqueda (SKU exacto primero), venta (stock + caja en una
   transacción, precio ≤ el de la sucursal, `sin_stock` con la nota del descuadre), anulación hasta 2 días sin
   devoluciones y devoluciones parciales (lo devuelto de una línea suma exacto su total). `prefijo_venta` en
   Sucursales. Las cuentas bancarias se pueden listar también con Caja, Mostrador (vender) o Pedidos (gestionar),
   para elegir la cuenta de una transferencia. Pruebas: 38 de punta a punta, y siguen pasando todas las anteriores.
5. ✅ **Panel**: *Mostrador* (Ventas) con buscador de teclado (Enter agrega; no actúa sobre resultados de una
   búsqueda anterior), precio negociable a la baja, aviso de stock, cliente opcional y cobro en uno o dos medios con
   vueltas; mini recibo para imprimir si lo piden, anular y devolver; lista de ventas. *Caja* (Finanzas) con abrir,
   cerrar (diferencia en vivo y nota si no cuadra), comprobante de cierre imprimible, otros ingresos, consignar o
   retirar, saldos y saldo inicial de las cuentas, movimientos con filtros y egresos (con foto o PDF, categorías y
   anulación). El **cobro al entregar** un pedido de contado, en el pedido y en la guía. Prefijo de las ventas en
   Sucursales. Probado en el navegador, también a 375 px.
6. ✅ **Docs**: `contabilidad.md` (fase 5 ✅ y cómo quedó), `AGENTS.md`, `auth.md` (módulos Mostrador y Caja, y
   auditoría), `scope.md` y `diseno.md` (grupos del menú).

## 5. Verificación

1. **Venta**: total igual a `CalcularTotales`; descuenta el stock; numera sin huecos con ventas simultáneas; sin turno
   abierto responde 422; pagos que no suman el total, 422; las vueltas bien calculadas.
2. **Anulación**: devuelve el stock y saca el ingreso; dos veces no; fuera del turno solo con `caja:gestionar`.
3. **Caja**: un turno abierto por caja; el esperado cuadra con base + entradas − salidas en efectivo; las
   transferencias no tocan el efectivo; un turno cerrado no cambia; los movimientos no se editan ni se borran
   (trigger).
4. **Recibos**: el de efectivo entra al turno; su anulación sale; sin turno, según D12.
5. **Egresos**: el adjunto no se abre sin sesión ni desde otra cuenta o sucursal (404); el de efectivo baja el
   esperado; el de transferencia, el saldo de la cuenta.
6. **Permisos**: otra cuenta u otra sucursal → 404; un cajero sin `caja:gestionar` no anula ventas de turnos cerrados;
   el superadmin no vende ni abre cajas (403).
7. **Navegador**: mostrador con teclado y en tableta, mini recibo impreso, cierre impreso, a 375 px.
8. Siguen pasando las pruebas de las fases anteriores (bonos, clientes, cartera, guías).

## Riesgos

- **Stock negativo** (D3): si se permite, el inventario se puede descuadrar sin que nadie lo note. Se mitiga con el
  aviso en la venta, la pestaña *Agotados* y la auditoría.
- **Efectivo fuera del sistema**: si alguien cobra un pedido de contado o un abono sin registrarlo, el cierre no
  cuadra. Es justo lo que el cierre debe mostrar.
- **Ritmo del mostrador**: si la pantalla es lenta, el cajero vuelve al papel. La búsqueda debe responder rápido y la
  venta guardarse con una sola acción.
- **Soportes con datos de terceros** (Ley 1581): las facturas de proveedores llevan NIT y datos personales; por eso el
  almacenamiento es privado y con permiso.

## Preguntas para la distribuidora

1. **Precios en el mostrador**: ¿se vende al mismo precio de la sucursal o hay precio de mostrador distinto? ¿El
   cajero puede dar descuentos? ¿Con algún tope o con autorización?
2. **Stock insuficiente**: si el sistema dice que no hay pero el producto está en el mostrador, ¿se deja vender (y se
   corrige el inventario después) o se bloquea?
3. **Fiado en el mostrador**: ¿se vende a crédito en el mostrador a clientes conocidos (nace una cuenta por cobrar,
   como en los pedidos) o el mostrador es solo de contado?
4. **Pago mixto**: ¿pasa que un cliente pague parte en efectivo y parte por transferencia?
5. **Bonos**: ¿las compras de mostrador ganan bono? ¿Se puede usar el saldo de bonos en el mostrador?
6. **Cajas y turnos**: ¿hay una sola caja por sucursal o pueden vender dos personas a la vez con su propia caja? ¿El
   cierre es por día o por turno (cambio de cajero)? ¿Con qué base se abre?
7. **Pedidos de contado**: cuando se entrega un pedido de contado, ¿quién recibe el dinero (el repartidor, la caja)?
   ¿Lo registramos al marcar *entregado*, preguntando el medio de pago, y entra a la caja de la sucursal?
8. **Egresos**: ¿qué categorías usan hoy (arriendo, servicios, transporte, nómina, compras…)? ¿Cualquiera con permiso
   registra un egreso o necesita aprobación? ¿Con qué saldo arranca cada cuenta bancaria y desde qué fecha?
9. **Anulaciones**: ¿hasta cuándo se puede anular una venta de mostrador y quién? ¿Hacen devoluciones de una parte de
   la venta?
10. **Mini recibo**: ¿`VM` les sirve como prefijo? ¿Lo imprimen siempre o solo si el cliente lo pide?

## Respuestas del desarrollador (22 de diciembre de 2026)

1. El precio del mostrador es el de la sucursal (la *Ferretería* no se mezcla con la *Distribuidora*); el cajero
   puede negociar a la baja (D4).
2. Con stock insuficiente se deja vender, con una anotación del descuadre de inventario (D3).
3. El mostrador es siempre de contado (D6).
4. Se puede pagar con dos medios a la vez; se registran los dos pagos (D6).
5. Sin bonos en el mostrador (D5).
6. Una caja por sucursal (D8).
7. El cobro de los pedidos de contado entra a la caja, con los datos del pago al entregar (D12b).
8. Cualquiera registra egresos; las categorías son las de la lista y se pueden agregar más (D13).
9. Anular hasta 2 días después, cualquiera; también devoluciones (D7).
10. El mini recibo se imprime solo si el cliente lo pide (D16).
