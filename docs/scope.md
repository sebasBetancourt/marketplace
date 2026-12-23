# Scope del proyecto

Qué entra en cada versión y qué queda para después. El esquema de datos está en
[`api/db/migrations/00001_init.sql`](../api/db/migrations/00001_init.sql).

Última actualización: 11 de diciembre de 2026.

---

## Roles

| Rol | Qué ve y qué hace |
|---|---|
| `superadmin` | Todo: todos los proveedores, productos, stock, clientes y pedidos. |
| `proveedor` | Su distribuidora: sus productos con detalle (precio, IVA, stock) y sus pedidos. |
| `operador_pedidos` | Gestiona pedidos. Ligado a una distribuidora ve solo los de ella; sin distribuidora ve los de todas. |
| `cliente` | Ferretería registrada: catálogo, carrito propio, pedidos y su historial. |
| Público (sin sesión) | Catálogo sin precios (salvo que el proveedor los haga públicos). Carrito en localStorage. **No puede enviar pedidos**: debe crear una cuenta. |

Visibilidad de precios por proveedor: `publico`, `registrados` u `oculto`.
El stock **nunca** lo ve el cliente. Solo la distribuidora maneja ese número.

**Precio e IVA:** el proveedor pone el precio y decide por producto si se le suma IVA (0 % = sin IVA, 5 % o 19 %).

**Login:** con email **o** celular. Los dos son únicos y al menos uno es obligatorio.

**Pedido mínimo y máximo:** no hay, por ahora.

## Flujo de un pedido

```
carrito ─► pendiente ─► en_negociacion ─► confirmado ─► entregado
               │
               ├─► cancelado (cliente)
               ├─► rechazado (proveedor)
               └─► fallido (error técnico)
```

1. El cliente envía su carrito. Se crea un `pedido` y **un subpedido por proveedor**.
2. El proveedor (o un operador) habla con el cliente y define el precio y los detalles. El **precio acordado** puede
   subir o bajar frente al precio estándar del producto.
3. El proveedor marca **manualmente** si la compra se hizo (`confirmado`) o no.
4. El stock se descuenta **manualmente**. Cada movimiento queda registrado y, si es por un pedido, ligado a él.
5. Aviso de stock (**solo en el panel**, el cliente no lo ve): si un subpedido pide más unidades de las que hay
   en stock, se marca. Se calcula al consultar, no se guarda. El pedido sigue su curso igual.

Cada cambio de estado queda en `pedido_eventos` (quién, cuándo, de qué estado a cuál).

---

## v0: Piloto (semana del 28 de diciembre de 2026)

Un solo proveedor (la distribuidora de Cristian) y 5 ferreterías.

**Accesos**
- Login con email o celular y contraseña. Sesiones en la base de datos.
- El superadmin crea al proveedor. El proveedor (o el superadmin) crea las cuentas de las 5 ferreterías.
  Todavía no hay registro abierto.

**Panel (React + Vite)**

- ✅ Productos: lista con pestañas por estado, búsqueda y paginación; ficha para crear y editar (precio sin IVA,
  IVA por producto o "se negocia", SKU, unidad de venta, categoría, marca, stock inicial, fotos en disco de la API);
  importar CSV (crear o actualizar por SKU); el superadmin bloquea con motivo.
- ✅ Categorías (superadmin): globales, en dos niveles (categoría › subcategoría), se desactivan en lugar de borrarse,
  con el número de productos de cada una. La lista de activas es pública (`GET /categorias`) y la tienda ya navega con
  ellas (portada, catálogo y página de cada categoría con sus subcategorías).
- ✅ Productos: crear, editar, desactivar e importar por CSV.
- Precio estándar e IVA por producto (sin IVA, 5 % o 19 %).
- ✅ Stock: inventario con mínimo, costo promedio y valor; movimientos a mano (entrada, conteo, pérdida, devolución y
  salida por pedido); el pedido **no** descuenta solo — desde el subpedido confirmado hay un atajo que precarga
  cantidades; importar CSV (vista previa y aplicar); el stock y el costo nunca llegan a la tienda.
- ✅ Mi distribuidora (rol proveedor): datos de contacto, WhatsApp para pedidos y quién ve los precios
  (todos, solo con cuenta o nadie). El slug de la tienda no cambia.
- ✅ Clientes: las ferreterías que le enviaron un pedido aparecen solas; la distribuidora también registra a mano
  las que ya le compran por fuera (con su autorización, Ley 1581) y, si quiere, les crea una cuenta con contraseña
  temporal. Si ya existe una ferretería con ese NIT o teléfono, se vincula en lugar de duplicarla. Cada
  distribuidora ve solo sus clientes y solo sus pedidos con ellos.
- ✅ Clientes, fase 2 ([`plan-fase2-clientes.md`](plan-fase2-clientes.md)): datos de facturación (documento con DV,
  responsabilidades, municipio DANE, correo de facturación y ubicación), compartidos y editables por la ferretería,
  las cuentas que la tienen como cliente y el superadmin, con auditoría; condiciones por sucursal (contado o crédito,
  plazo, cupo) y bloqueo manual para pedidos nuevos; filtros "A crédito", "Bloqueados" y "Faltan datos";
  importación por CSV con vista previa e invitación a la tienda por WhatsApp (enlace de un solo uso).
- ✅ Cartera, fase 3 ([`plan-fase3-cartera.md`](plan-fase3-cartera.md)): al confirmar un pedido se elige contado o
  crédito (con el plazo y el cupo a la vista); a crédito nace la cuenta por cobrar, que vence desde la entrega.
  Sección **Cartera** con edades y recaudo del mes; estado de cuenta por cliente; registrar pagos con reparto
  sugerido, recibos de caja numerados por sucursal y recibo de pago final (imprimibles); saldo a favor; anulaciones
  con motivo; cuentas bancarias; importación de la cartera inicial de Siscontri. Módulo de permisos *Cartera*.
- ✅ Guía de despacho, fase 4 ([`plan-fase4-despacho.md`](plan-fase4-despacho.md)): guía por subpedido confirmado,
  numerada por sucursal (`GD-0001`), con los datos congelados, enlace a Google Maps y dos firmas; se imprime en dos
  copias (cliente y distribuidora). Sección **Despachos** con lo que falta entregar. Enlace externo para el
  transportista (7 días, sin documento ni precios). En la tienda, "Despachado" y *Ver guía* en *Mis pedidos*.
  Generar la guía no cambia el estado del pedido. Módulo de permisos *Despachos*.
- ✅ Mostrador y caja, fase 5 ([`plan-fase5-mostrador-caja.md`](plan-fase5-mostrador-caja.md)): **Mostrador** (venta
  rápida de contado con buscador de teclado, precio negociable a la baja, pago en uno o dos medios, mini recibo
  `VM-0001`, anulación hasta 2 días y devoluciones parciales; descuenta el stock aunque no alcance, con la nota del
  descuadre). **Caja** por sucursal y por turnos (abrir con base, cerrar contando, comprobante), egresos con foto o
  PDF privados y categorías, otros ingresos, consignar o retirar, saldos por cuenta bancaria. Los recibos en
  efectivo y el cobro de los pedidos de contado (al entregarlos) entran a la caja. Módulos de permisos *Mostrador* y
  *Caja*.
- ✅ Facturación electrónica con Factus, fases 6 y 7 ([`plan-fase6-7-facturacion.md`](plan-fase6-7-facturacion.md)):
  **Integraciones** (conexiones de Factus con versión y ambiente, rangos por sucursal), facturas desde pedidos
  (totales, parciales y agrupadas), desde el mostrador y directas, notas crédito y débito con sus efectos en
  inventario, bonos, cartera y saldo a favor, PDF y XML. En la tienda, las facturas de producción en *Mis pedidos*.
  Módulo de permisos *Facturación*. Falta probar con el sandbox real y la primera factura de producción.
- ✅ Compras e informes, fases 8 y 9 ([`plan-fase8-9-compras-informes.md`](plan-fase8-9-compras-informes.md)):
  **Compras** a terceros con factura del proveedor o con **documento soporte** (Factus), mercancía al inventario con
  su costo, gastos con categoría, retenciones, pago de contado como egreso y nota de ajuste. **Informes** de ventas
  (comercial y fiscal), recaudo, caja, egresos y compras, movimientos, cartera al corte, IVA y rechazados, con CSV.
  **Vendedores** por cliente y sucursal. Módulos de permisos *Compras* e *Informes*.
- ✅ Proveedores (superadmin): lista con estado, visibilidad y actividad; detalle para editar datos y visibilidad;
  suspender con motivo (sale de la tienda, no recibe pedidos nuevos, los abiertos siguen) y reactivar. La
  distribuidora suspendida ve un aviso con el motivo en todo el dashboard.
- Pendiente: que la ferretería registrada a mano acepte la política de tratamiento de datos al ingresar por
  primera vez (hoy queda sin fecha de aceptación).
- ✅ Usuarios: el proveedor ve y crea solo a su equipo; el superadmin ve a todos (pestaña Ferreterías). Contraseña
  temporal, restablecer, activar/desactivar, cerrar sesiones y quitar 2FA, con confirmación. Nadie se desactiva a sí
  mismo ni se deja la plataforma sin un superadmin.
- ✅ Bandeja de pedidos: pestañas por estado con contadores, búsqueda por ferretería; detalle con precio acordado
  editable, aviso de stock, datos de la ferretería (WhatsApp y llamada), historial y acciones. Transiciones:
  nuevo → en negociación | confirmado | rechazado (con motivo); en negociación → confirmado | rechazado;
  confirmado → entregado. Para confirmar todo debe tener precio; lo que no se negoció queda al precio estándar.

**Tienda (Next.js)**
- ✅ API pública del catálogo (`/catalogo/*`): lista con búsqueda (tolera errores de tipeo), filtro por categoría
  (incluye subcategorías) y por distribuidora, ficha y datos de la distribuidora. Nunca devuelve el stock. La lista y
  la ficha son iguales para todos y se pueden cachear; los precios "solo registrados" se piden aparte en
  `/catalogo/precios`, que depende de la sesión.
- ✅ Tienda conectada al catálogo: portada (lo más nuevo), catálogo, categorías, búsqueda y página de cada proveedor
  con tarjetas y paginación; ficha de producto con caja de compra y características. El precio se ve según la
  visibilidad de la distribuidora ("Ingresa para ver el precio" o "Precio a convenir"). Pendiente: fotos.
- Catálogo por categorías, búsqueda y página de producto, con o sin precio según el proveedor.
- ✅ Carrito en la base de datos para clientes registrados y en localStorage para anónimos (se suma al iniciar sesión).
  Admite varias distribuidoras, agrupa por distribuidora, marca los productos que dejaron de estar a la venta y
  muestra un total estimado solo con los precios visibles.
- ✅ Envío del pedido, solo con sesión iniciada (si es anónimo, se le pide crear la cuenta): dirección precargada y
  editable, notas, un subpedido por distribuidora. Un doble envío no duplica el pedido. Si una sucursal tiene
  bloqueada a la ferretería, el carrito y el envío muestran el motivo y su WhatsApp, y no dejan enviarle pedidos.
- ✅ "Mi ferretería": la ferretería ve y corrige sus datos de facturación, marca la ubicación de su local con el GPS
  del celular y ve qué proveedores la tienen bloqueada.
- ✅ "Estado de cuenta": la ferretería ve lo que debe a cada proveedor, cuándo vence, sus pagos, su saldo a favor y su
  cupo disponible.
- ✅ "Mis pedidos": lista y detalle por distribuidora, con estado, historial, cancelación (antes de confirmar) y
  enlace a WhatsApp de la distribuidora. Nunca muestra el precio estándar de una distribuidora que oculta sus
  precios: solo el acordado.

**Avisos**
- Al proveedor le llega un aviso de pedido nuevo. En el piloto es por email o Telegram, porque la API oficial
  de WhatsApp requiere verificar el negocio en Meta. La verificación se inicia en paralelo.
- Link `wa.me` para que el cliente y el proveedor hablen sobre el pedido.

## v1: Enero de 2027

- Avisos por la API oficial de WhatsApp, con colas en River.
- Recordatorios de recompra.
- Precios por cliente (un ajuste sobre el precio estándar, relacionado con el cliente).
- ~~Registro abierto de proveedores~~ (adelantado al piloto: se registran desde la tienda y publican sin aprobación previa).
- Carrito y checkout con varios proveedores (el modelo ya lo soporta).

## Futuro (sin fecha)

- **Sucursales y módulo contable**: alcance cerrado en [`contabilidad.md`](contabilidad.md) (sucursales como
  vendedores, permisos por módulo, crédito y cartera, recibos, guía de despacho, mostrador, caja y facturación
  electrónica con Factus). ✅ Fase 1: sucursales (catálogo, stock, pedidos, clientes y bonos por sucursal; cada una
  es un vendedor en la tienda), perfiles de permisos y sucursales por usuario del equipo, y selector de sucursal en
  el panel. ✅ Fase 2: datos fiscales, condiciones de crédito y bloqueo por sucursal, importación de clientes e
  invitaciones. ✅ Fase 3: cartera, recibos de caja, saldo a favor y cartera inicial. ✅ Fase 4: guía de despacho.
  ✅ Fase 5: mostrador y caja. ✅ Fases 6 y 7: facturación electrónica con Factus (falta el sandbox real).
  ✅ Fases 8 y 9: compras, documento soporte, informes y vendedores. ✅ Fase 10: intereses de mora,
  pérdida de bonos por mora y prueba de entrega con foto ([`plan-fase10-mora-entrega.md`](plan-fase10-mora-entrega.md)).
  El módulo contable queda completo.
- **Funciones tomadas de Siscontri** (hoja de ruta, para aprobar): listas de precios por cliente, presentaciones,
  **cotizaciones desde el panel**, costo de ventas y estado de resultados, cuentas por pagar, inventario, rutas de
  preventa y comisiones. Ver [`retroalimentacion-siscontri.md`](retroalimentacion-siscontri.md).
- **Pedido mínimo y máximo** por proveedor o por producto.
- **Bonos** para clientes: diseño cerrado en [`bonos.md`](bonos.md) (billetera por sucursal, bono al entregar,
  redimible en el siguiente pedido). ✅ Fase 1: reglas de bono en el dashboard (crear, editar, desactivar, con vista
  previa). ✅ Fases 2 y 3: la regla se congela al enviar, el bono entra a la billetera al entregar, "Mi billetera" en
  la tienda, "Usar mi saldo" al enviar el pedido, aviso de bono en el carrito y billetera con ajuste manual en la
  ficha del cliente. ✅ Fases 4 y 5: insignia en tarjeta y ficha, fila "Productos con bono" en la portada,
  vencimiento automático cada hora y reporte de bonos en el dashboard.
- **Comisión** de la plataforma por transacción (agregar `comision_pct` al proveedor y una copia en el subpedido).
- Feed de catálogo para Meta, pautas y anuncios desde el sistema.
- Pagos en línea (Wompi o MercadoPago).
- Rankings de proveedores, app móvil o PWA, logística.
- Redis para caché, si una medición lo justifica.

## Lo que se descartó

- **Tabla de leads o cotizaciones separada.** El pedido en estado `en_negociacion` *es* la cotización.
  Esto obliga a que el contacto con el proveedor pase por el sistema, así que la venta queda registrada.

---

## Preguntas abiertas

Ninguna por ahora. Las respuestas del 9 de diciembre de 2026 ya están aplicadas arriba y en el esquema.
