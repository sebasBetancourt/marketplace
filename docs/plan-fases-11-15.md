# Plan de implementación — Fases 11 a 15: lo que falta después del módulo contable

Del 23 de diciembre de 2026, **para aprobar**. Con la fase 10 quedó completo el módulo contable
([`contabilidad.md`](contabilidad.md)). Lo que sigue es la hoja de ruta tomada de Siscontri
([`retroalimentacion-siscontri.md`](retroalimentacion-siscontri.md)), bloques A a E, más unos cierres pendientes.
Cada fase trae su base de datos, API, pantallas, orden de trabajo, verificación y **preguntas para la
distribuidora**. Ninguna regla de negocio nueva se da por hecha: donde falta la respuesta, la fase arranca con un
valor por defecto seguro y configurable (como en la fase 10) o espera la respuesta, según se indica.

> Documento interno. El concepto del negocio es confidencial.

| Fase | Bloque | Qué | Migración |
|---|---|---|---|
| 0 | — | Cierres: Factus real, aviso de usura vieja, pulidos | — |
| 11 | A | Listas de precios por cliente, presentaciones (caja/unidad), precio por margen, cambios de precio en bloque | `00018_precios.sql` |
| 12 | B | Cotizaciones desde el panel, prospectos con seguimiento, varias direcciones por cliente | `00019_cotizaciones.sql` |
| 13 | C | Costo de ventas y estado de resultados, cuentas por pagar, devoluciones de compras | `00020_costos_cxp.sql` |
| 14 | D | Inventario: código de barras, tomas de inventario, traslados, ubicaciones, etiquetas | `00021_inventario.sql` |
| 15 | E | Rutas de preventa, reparto por vehículo, comisiones de vendedores | `00022_rutas_comisiones.sql` |

Reglas que valen para todas: `proveedor_id` y `sucursal_id` con llave compuesta en lo que sea de una sucursal; SQL
solo por sqlc con parámetros; texto libre por `validacion.Texto`; movimientos de dinero y de saldo de solo inserción;
numeración por sucursal con prefijo configurable; auditoría de cada cambio; OpenAPI y `pnpm gen:api`; pantallas con
el kit de admin ([`diseno.md`](diseno.md), [`handoff-listas.md`](handoff-listas.md)); una suite e2e por fase y la
regresión completa antes de cerrarla.

---

## Fase 0 — Cierres pendientes (en paralelo, sin migración)

1. **Factus contra el sandbox real** (fases 6 a 8 se probaron con un Factus falso): conexión de prueba, una factura,
   una nota crédito y débito, un documento soporte y su nota de ajuste; comparar los campos con lo que devuelve el
   falso y ajustar. Luego, la **primera factura de producción acompañada**. Lo hace el desarrollador con las
   credenciales (nunca en el repositorio ni en el chat).
2. **Aviso de usura vieja** (pendiente de la fase 10): banner en *Intereses de mora* y en *Tasa de usura* cuando la
   tasa vigente tiene más de 35 días.
3. **Factus falso con PDF de verdad**: que `factus_falso.py` devuelva un PDF válido de una página, para probar la
   vista previa de PDF en el panel sin trucos.
4. **Filtros de varias opciones**: la API acepta listas (`estado=pendiente,en_negociacion`, `categoria=1,2`) y los
   desplegables usan `Casillas` donde tenga sentido (Pedidos por estado, Productos por categoría).

Verificación: suites existentes en verde; una factura validada en el sandbox real con su PDF visible en el panel.

---

## Fase 11 — Precios (bloque A)

### Qué entrega

1. **Listas de precios por sucursal** (Mayorista, Detallista…). Cada cliente puede tener la suya; sin lista, paga el
   precio base del producto (el de hoy). La tienda, el carrito, el pedido y el mostrador usan el precio del cliente.
2. **Presentaciones** por producto: unidad, caja x12, paquete x100… con su equivalencia en la unidad base y precio
   propio u obtenido por la equivalencia. El stock se lleva siempre en la unidad base.
3. **Precio por margen**: margen por producto o por categoría; el panel sugiere el precio desde el costo promedio y
   avisa cuando el margen real cae por debajo del objetivo.
4. **Cambios de precio en bloque**: subir o bajar un % (o fijar margen) por categoría, marca o lista, con redondeo,
   vista previa y deshacer; historial de precios.

### Lo que ya existe y se reutiliza

- `productos.precio` (sin IVA, nulo = a convenir) y `iva_pct`; `costo_promedio` desde la fase 8.
- La visibilidad de precios por sucursal (`sucursales.visibilidad_precios`): una lista **nunca** muestra un precio
  que la sucursal oculta.
- `detalle_pedido` copia `precio_estandar` al crear el pedido y guarda `precio_acordado` en la negociación; el
  mostrador guarda `precio_lista` y `precio`; los bonos se calculan sobre el precio pagado.
- Importación por CSV de productos (`platform/csvx`) y actualización de precios por CSV del stock como patrón.

### Hallazgos

1. **El precio se lee en cinco lugares** (catálogo, carrito, creación del pedido, mostrador y reglas de bono). Todo
   debe pasar por **una sola función** (`precios.Efectivo`) y una sola expresión SQL (`coalesce(pl.precio,
   p.precio)`), o habrá precios distintos entre la tienda y el pedido.
2. **El catálogo público no sabe quién mira** cuando no hay sesión: sin sesión se ve el precio base (o ninguno, si la
   sucursal los oculta); con sesión de ferretería, el de su lista. Las páginas del catálogo que se cachean (SEO)
   muestran solo el base; el precio de la lista se pide aparte con la sesión. **Nunca se cachea un precio de lista.**
3. **Presentación y stock**: hoy `cantidad` es la unidad de venta. Con presentaciones, cada línea guarda
   `presentacion_id` y `factor` copiados, y todo movimiento de stock usa `cantidad × factor`.
4. **Bonos con cantidad mínima** cuentan "unidades": hay que decidir si una caja x12 cuenta 1 o 12 (pregunta 4).
5. **Factus** pide la unidad de medida por línea: cada presentación lleva su `unidad_dian`.

### Decisiones de diseño (para aprobar)

- **D1 · Listas**: `listas_precios (proveedor, sucursal, nombre, activa)` y `precios_lista (lista, producto,
  presentacion?, precio)`; el precio de lista es **absoluto** (no un % sobre el base) para que la grilla sea como la
  de Siscontri; un atajo crea una lista "base −5 %".
- **D2 · Cliente**: `proveedor_clientes.lista_precios_id` (nula = base). Se fija en *Condiciones* del cliente y en la
  importación de clientes.
- **D3 · Precio efectivo**: lista del cliente → precio de la lista para esa presentación → precio base × factor (o
  el de la presentación). Si el producto no está en la lista, cae al base.
- **D4 · Presentaciones**: `presentaciones_producto (producto, nombre, factor, unidad_dian, precio?, codigo_barras?,
  activa)`; la unidad base es la presentación implícita con factor 1 (la de hoy). Se agregan `presentacion_id` y
  `factor` a carrito, detalle de pedido, detalle de mostrador, líneas de factura y de compra.
- **D5 · Margen**: `productos.margen_bp` y `categorias.margen_bp` (nulos = sin objetivo). Precio sugerido = costo ×
  (1 + margen) **o** costo ÷ (1 − margen) según la pregunta 3. Solo se sugiere: el precio no cambia solo.
- **D6 · En bloque**: vista previa con el precio actual, el nuevo y el margen resultante por fila; redondeo a 50, 100
  o 1.000; se aplica en una transacción; cada cambio queda en `historial_precios (producto, lista?, presentacion?,
  antes, despues, motivo, lote, usuario, fecha)` y un lote se puede deshacer mientras nadie haya cambiado esos
  precios después.
- **D7 · Permisos**: módulo nuevo *Precios* (`precios:ver`, `precios:gestionar`) en el grupo inventario; la grilla de
  listas y los cambios en bloque piden `precios:gestionar`.

### 1. Base de datos (`00018_precios.sql`)

- `listas_precios`, `precios_lista` (único por lista, producto y presentación), `presentaciones_producto`,
  `historial_precios`.
- `proveedor_clientes.lista_precios_id`; `productos.margen_bp`; `categorias.margen_bp`.
- `presentacion_id` + `factor` en `carrito_items`, `detalle_pedido`, `detalle_venta_mostrador`,
  `lineas_documento` y `detalle_compra` (factor por defecto 1: lo existente no cambia).
- Permisos `precios:ver` y `precios:gestionar` en el CHECK de `perfiles_permiso`.

### 2. API

- `internal/precios`: `Efectivo(cliente, sucursal, producto, presentacion)` y su variante por lote para listas;
  CRUD de listas; grilla (`GET/PUT /precios/listas/{id}/grilla`, paginada y con filtros); `POST /precios/bloque`
  (vista previa y aplicar); `POST /precios/bloque/{lote}/deshacer`; historial por producto.
- `productos`: presentaciones (`/productos/{id}/presentaciones`), margen y precio sugerido en la ficha.
- `catalogo` y `carrito`: precio de la lista con sesión de ferretería (`GET /catalogo/precios?ids=` sin caché).
- `pedidos.Crear` y `mostrador`: copian el precio efectivo y la presentación; `stock` usa `cantidad × factor`.
- `clientes`: lista en condiciones e importación; `facturacion`: unidad de la presentación en Factus.

### 3. Pantallas

- **Precios → Listas**: lista de listas y **grilla tipo hoja de cálculo** (producto, presentación, base, costo,
  precio de cada lista, margen), edición en la celda, filtros por categoría y marca.
- **Precios → Cambiar en bloque**: asistente de 3 pasos (qué productos, qué cambio, vista previa) y deshacer.
- **Producto**: pestaña *Presentaciones* y bloque *Margen* con el precio sugerido.
- **Cliente → Condiciones**: lista de precios. **Tienda**: precio de la lista del cliente y selector de
  presentación en la ficha y el carrito. **Mostrador**: presentación y lista del cliente elegido.

### 4. Orden de trabajo

1. Migración y `precios.Efectivo` con pruebas unitarias. 2. Presentaciones en producto, carrito, pedido, mostrador y
stock. 3. Listas y grilla. 4. Precio de lista en tienda, carrito y pedido. 5. Margen y precio sugerido. 6. Cambios en
bloque e historial. 7. Panel y tienda. 8. Docs (`AGENTS.md`, `scope.md`, `bonos.md`).

### 5. Verificación

- Un cliente con lista Mayorista ve y paga ese precio en la tienda, el carrito y el pedido; otro sin lista, el base.
- Una sucursal que oculta precios no los muestra aunque haya lista.
- Vender 2 cajas x12 descuenta 24 unidades; la factura lleva la unidad de la caja.
- El cambio en bloque solo toca lo filtrado, se ve igual en la vista previa y se deshace.
- Sin sesión, el catálogo muestra el base; ninguna respuesta con precio de lista queda en caché.

### Preguntas

1. ¿Cuántas listas de precios manejan hoy y a quién se le asigna cada una? ¿Cambian por sucursal?
2. ¿Venden los mismos productos por caja y por unidad? ¿La caja tiene precio propio o es el de la unidad × cantidad?
3. ¿Cómo ponen hoy el precio desde el costo: costo × (1 + margen) o costo ÷ (1 − margen)? ¿Con o sin IVA?
4. Un bono "desde 12 unidades": ¿una caja x12 cuenta como 12?
5. ¿Quién puede cambiar precios en bloque (dueño, alguien del equipo)?

---

## Fase 12 — Cotizaciones, prospectos y direcciones (bloque B)

### Qué entrega

1. **Cotizaciones desde el panel**: cliente o prospecto, sucursal, productos y presentaciones con el precio de su
   lista (editable), validez, nota; numeración `COT` por sucursal; estados `borrador → enviada → aceptada |
   rechazada | vencida`; documento imprimible con vista previa (componente `HojaImpresion`).
2. **Envío** por enlace (WhatsApp) y en la tienda (*Mis cotizaciones*), donde la ferretería la **acepta** y nace el
   pedido con esos precios; a un prospecto, el enlace lo invita a crear su cuenta.
3. **Convertir en pedido** desde el panel (cuando el cliente acepta por teléfono) y **duplicar**.
4. **Prospectos** con notas de seguimiento, e informes de productos cotizados y tasa de conversión.
5. **Varias direcciones de entrega** por cliente, elegibles en el carrito, el pedido y la guía.

### Lo que ya existe y se reutiliza

- Clientes registrados por la distribuidora sin cuenta (`origen = manual`) e **invitaciones de un solo uso** (fase 2):
  un prospecto es un cliente manual sin pedidos; no hace falta otra tabla.
- El pedido `en_negociacion` y el precio acordado; enlaces con token (guía de despacho); numeración por sucursal.
- Las listas de precios de la fase 11.

### Decisiones de diseño (para aprobar)

- **D1** `cotizaciones (proveedor, sucursal, cliente, numero, estado, valida_hasta, nota, vendedor, creado_por,
  pedido_id?)` y `detalle_cotizacion` con precio, IVA, presentación y factor **congelados**.
- **D2** Aceptar crea el pedido con `precio_acordado` = precio cotizado, en estado **confirmado o pendiente** según
  la pregunta 2; la cotización guarda el `pedido_id` y no se acepta dos veces.
- **D3** Vencer: la tarea horaria (como la de mora) pasa a `vencida` lo enviado con `valida_hasta` < hoy.
- **D4** Enlace público con token de un solo cliente (hash SHA-256, vence con la cotización), como la guía.
- **D5** Seguimiento: `notas_cliente (cliente, sucursal, texto, tipo llamada|visita|whatsapp|otro, usuario, fecha)`.
- **D6** Direcciones: `direcciones_cliente (cliente, nombre, direccion, municipio, lat, lng, principal)`; el pedido y
  la guía copian la elegida (texto congelado, como hoy).
- **D7** Permisos: módulo *Cotizaciones* (`cotizaciones:ver`, `cotizaciones:gestionar`) en el grupo ventas.

### Base de datos, API y pantallas

- `00019_cotizaciones.sql`: las tablas de D1, D5 y D6; `prefijo_cotizacion` en `sucursales` (`COT`).
- API `internal/cotizaciones`: CRUD, enviar (genera enlace), aceptar (tienda y enlace), convertir, duplicar,
  rechazar, informes; `clientes`: notas y direcciones; `pedidos.Crear` acepta `direccion_id`.
- Panel: *Cotizaciones* (lista con la barra de filtros, editor tipo factura, vista previa), notas en la ficha del
  cliente, direcciones en el cliente. Tienda: *Mis cotizaciones* y aceptar; selector de dirección en el carrito.

### Verificación

Cotizar a un cliente con lista, enviar, aceptar en la tienda y ver el pedido con esos precios; cotizar a un prospecto
y que el enlace lo lleve a crear su cuenta; una vencida no se puede aceptar; convertir desde el panel; la tasa de
conversión cuadra.

### Preguntas

1. ¿Qué productos cotizan más y cómo envían hoy las cotizaciones (PDF, WhatsApp, papel)?
2. Al aceptar una cotización, ¿el pedido nace confirmado o queda para confirmar?
3. ¿Cuántos días de validez por defecto?
4. ¿Las cotizaciones las hacen los vendedores? ¿Cada uno ve solo las suyas?

---

## Fase 13 — Costo de ventas, estado de resultados y cuentas por pagar (bloque C)

### Qué entrega

1. **Costo de ventas**: cada venta (pedido entregado, mostrador, factura directa) guarda el **costo unitario** del
   momento (costo promedio), y las devoluciones lo revierten.
2. **Estado de resultados** por mes: ventas netas − costo de ventas = **utilidad bruta**; − egresos por categoría =
   **utilidad operativa**; margen por producto y por categoría.
3. **Cuentas por pagar**: compras a crédito con plazo, pagos y abonos (egresos que salen de la caja o de una
   cuenta), vencimientos y estado de cuenta por tercero.
4. **Devoluciones de compras**: parcial o total, sale la mercancía al costo y baja lo pagado (reintegro) o lo debido.

### Lo que ya existe y se reutiliza

- `costo_promedio` y `movimientos_stock.costo_unitario` (fase 8); compras con medio de pago; `caja.Registrar`;
  egresos por categoría; documento soporte y nota de ajuste; el patrón de cartera (saldo que **nunca se guarda**,
  movimientos de solo inserción, `pg_advisory_xact_lock`); informes al vuelo.

### Decisiones de diseño (para aprobar)

- **D1** `costo_unitario` en `detalle_pedido` (se fija al **entregar**, pregunta 1), en el detalle de mostrador y en
  las líneas de factura directa; sin costo (producto sin compras) cuenta como 0 y el informe lo avisa.
- **D2** Estado de resultados en `internal/informes` (sin tablas de resumen), vista comercial y fiscal como el de
  ventas, con CSV.
- **D3** `cuentas_por_pagar (proveedor, sucursal, tercero, compra, total, vence_en)` y `movimientos_cxp` de solo
  inserción (pago, nota de ajuste, devolución, anulación); el pago es un egreso por `caja.Registrar`.
- **D4** Compra con `medio = credito` y `plazo_dias` (por defecto el del tercero); no sale dinero al registrarla.
- **D5** `devoluciones_compra` con sus líneas: movimiento de stock `devolucion_compra` al costo de la compra; si era a
  crédito baja la cuenta por pagar; si era de contado, reintegro a la caja; con documento soporte, nota de ajuste.
- **D6** Permisos: *Cuentas por pagar* dentro del módulo Compras (`compras:gestionar`); el estado de resultados pide
  `informes:ver` más `compras:ver`.

### Base de datos, API y pantallas

- `00020_costos_cxp.sql`: columnas de costo, tablas de D3 y D5, `terceros.plazo_dias`, motivo de stock nuevo.
- API: costo al entregar y al vender; `GET /informes/resultados`; `internal/compras` con cuentas por pagar, pagos y
  devoluciones; estado de cuenta del tercero.
- Panel: *Compras → Por pagar* (con vencidos y edades, como Cartera), pago desde la compra o el tercero, devolución
  desde la compra; informe *Estado de resultados* con métricas y gráfica por mes.

### Verificación

Comprar a crédito, pagar en dos abonos y ver el saldo; devolver parte de una compra de contado y ver el reintegro y
el stock; vender, entregar y que el costo de ventas cuadre con el costo promedio de ese día; el estado de resultados
cuadra con ventas, costo y egresos del mes.

### Preguntas

1. ¿El costo de un pedido se toma al confirmar o al entregar?
2. ¿Compran a crédito a sus proveedores? ¿Con qué plazos?
3. ¿Qué gastos quieren ver separados en el estado de resultados?

---

## Fase 14 — Inventario (bloque D)

### Qué entrega

1. **Código de barras** por producto y presentación; búsqueda por código en el mostrador (lector o teclado) y en el
   panel.
2. **Tomas de inventario** por lotes (una categoría, una ubicación o todo): se cuenta en el celular, se ven las
   diferencias y al cerrar se generan los ajustes.
3. **Traslados entre sucursales** con documento numerado `TR`: sale de una, queda *en tránsito* y entra en la otra
   al recibirlo (con diferencias si llega distinto).
4. **Ubicación** por producto y sucursal (estante, pasillo) en la ficha, la toma y la guía de alistamiento.
5. **Etiquetas imprimibles** con código de barras y precio (hoja carta con varias etiquetas, vista previa).
6. Informes de **más vendidos** y **solicitados sin stock** (lo que piden y no hay).

### Decisiones de diseño (para aprobar)

- **D1** `productos.codigo_barras` y `presentaciones_producto.codigo_barras`, únicos por cuenta.
- **D2** `tomas_inventario (sucursal, alcance, estado abierta|cerrada, creado_por)` y `conteos_toma (toma, producto,
  contado, sistema_al_cerrar)`; al cerrar, un movimiento `ajuste` por diferencia con la toma como referencia.
- **D3** `traslados (origen, destino, numero, estado enviado|recibido|anulado)` y sus líneas; salida
  `traslado_salida` al enviar y entrada `traslado_entrada` al recibir, al costo de origen.
- **D4** `ubicaciones_producto (producto, sucursal, ubicacion)`.
- **D5** Código de barras Code 128 dibujado en el navegador (SVG, sin librerías externas ni dominios nuevos en la
  CSP).
- **D6** "Solicitados": se registra cuando una ferretería pide o busca un producto agotado (sin datos personales en
  el informe).

### Verificación

Leer un código en el mostrador agrega el producto; una toma con diferencias genera los ajustes al cerrar y no antes;
un traslado mueve el stock de una sucursal a otra al recibirse; las etiquetas se ven en la vista previa igual que
impresas.

### Preguntas

1. ¿Los productos ya traen código de barras del fabricante o hay que generarlos?
2. ¿Cada cuánto cuentan el inventario y cómo (todo de una vez o por secciones)?
3. ¿Mueven mercancía entre sucursales? ¿Quién la recibe?
4. ¿Qué tamaño de etiqueta usan?

---

## Fase 15 — Rutas de preventa, reparto y comisiones (bloque E)

### Qué entrega

1. **Rutas de preventa**: rutas por vendedor y día con sus clientes en orden; el vendedor registra la **visita** (con
   pedido, sin pedido y por qué) desde el celular; informe de efectividad (visitas con venta).
2. **Reparto**: planilla de cargue por vehículo y día con sus guías; impresión masiva de las guías de la planilla;
   entregas registradas por planilla (con la prueba de entrega de la fase 10).
3. **Comisiones**: reglas por vendedor, categoría o producto; base **vendido o cobrado** (pregunta 2); liquidación
   por periodo con su informe y CSV.

### Lo que ya existe y se reutiliza

Vendedores por cliente y sucursal (fase 9) y la venta que copia el suyo; guías de despacho y prueba de entrega;
cartera (para comisión sobre lo cobrado); informes.

### Decisiones de diseño (para aprobar)

- **D1** `rutas (sucursal, vendedor, nombre, dias)` y `ruta_clientes (ruta, cliente, orden)`; `visitas (ruta?,
  cliente, vendedor, fecha, resultado, pedido_id?, nota, lat?, lng?)`. La ubicación solo se guarda si el vendedor la
  permite (Ley 1581).
- **D2** `vehiculos` y `planillas_reparto (sucursal, vehiculo, conductor, fecha, estado)` con sus guías.
- **D3** `reglas_comision (sucursal, vendedor?, categoria?, producto?, porcentaje_bp, base)` (la más específica
  gana) y `liquidaciones_comision` congeladas por periodo.
- **D4** Permisos: módulo *Rutas y reparto* y *Comisiones* (esta, solo el dueño o con perfil).

### Verificación

Una ruta del día muestra sus clientes en orden y la visita con pedido enlaza el pedido; una planilla imprime todas
sus guías y al cerrarla quedan entregadas o devueltas; la liquidación de comisiones cuadra con lo vendido o cobrado
del periodo.

### Preguntas

1. ¿Los vendedores hacen rutas fijas por día? ¿Cuántos son?
2. ¿La comisión es sobre lo vendido o sobre lo cobrado? ¿Cambia por categoría?
3. ¿Cuántos vehículos reparten y quién los maneja?

---

## Después (según lo pida la operación)

Separados (reserva con abonos), retención en la fuente en ventas, obsequios, combos y variaciones, promociones con
precio tachado en la tienda, lotes y vencimientos, avisos por WhatsApp (proveedor de la API por definir) y la
importación de ventas desde Siscontri para la migración.

## Riesgos

- **Precios distintos entre tienda y pedido** (fase 11): una sola función de precio y pruebas que comparen las cinco
  rutas.
- **Stock con presentaciones** (fase 11): todo movimiento en la unidad base; una prueba por cada lugar que mueve stock.
- **Costo de ventas sin compras registradas** (fase 13): el informe avisa cuánto se vendió sin costo, para no mostrar
  márgenes falsos.
- **Alcance de la fase 15**: es la más grande; se puede partir en rutas, reparto y comisiones por separado.

## Orden sugerido para arrancar

1. Fase 0 (Factus real) en paralelo con las **preguntas de la fase 11**.
2. Fase 11 apenas se respondan las preguntas 1 a 3; sin respuesta, se arranca por presentaciones (que no dependen de
   cómo manejan las listas).
3. Fases 12 y 13 pueden ir en paralelo si hay dos personas; 14 y 15 después del piloto.
