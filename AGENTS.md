# AGENTS.md — Marketplace B2B Ferretero

Guía para cualquier agente de IA (Claude, Codex, Cursor, etc.) que trabaje en este repositorio.
Estado actual: **fase de diseño**. Hay esquema de datos (`api/db/migrations/`) y scope (`docs/scope.md`), pero todavía no hay código de aplicación.

---

## 1. Qué estamos construyendo

Un sistema de pedidos B2B para una **distribuidora mayorista de ferretería en Pasto, Nariño (Colombia)**
que vende a ferreterías. Hoy todo es físico: el distribuidor toma los pedidos y los entrega en persona,
sin canal digital.

El objetivo inmediato es **digitalizar la toma de pedidos** con las ferreterías que ya son clientes.
El objetivo a largo plazo es convertirlo en un **marketplace B2B multiproveedor** para el gremio ferretero.

### La lógica real del negocio (leer primero)

**Sector:** gremio ferretero. Es el sector principal; un proveedor puede tener sucursales de otro rubro (la distribuidora piloto tiene una de comida). La visión multisector de más abajo es a largo plazo.

**El dolor de la ferretería:** hoy tiene que pedir cada cosa en un lugar distinto, a varios proveedores.
Eso le cuesta tiempo y gestión. Lo que quiere es simple: **rápido, confiable y con buena relación calidad-precio**.

**La promesa:** **todos los proveedores y todo su catálogo en un solo lugar**. La tienda busca, compara
y hace **un solo pedido**, aunque los productos vengan de varios proveedores. La meta a largo plazo es ser
*la* red donde se encuentran los proveedores y las tiendas del gremio. El negocio está en esa red.

**La herramienta tiene dos caras:**

1. **Red / marketplace** (hacia afuera): los proveedores suben su catálogo y las tiendas compran en un solo lugar.
2. **Herramienta para el negocio propio** (hacia adentro): ayuda a la distribuidora actual, que es el proveedor #1, a:
   - Gestionar productos, stock, clientes y pedidos.
   - Ganar **visibilidad y marca** en redes sociales: publicar el catálogo y lanzar **pautas y anuncios desde el propio sistema**.
   - **Automatizar** la operación (avisos, recordatorios de recompra, seguimiento), porque **el equipo es pequeño**
     y tiene que crecer sin perder el control de la gestión.

La operación del negocio ya funciona. Lo que falta es **visibilidad y velocidad para expandirse**.

### Implicaciones de diseño

- **Un pedido de la tienda puede incluir productos de varios proveedores.** El modelo debe permitir
  dividirlo por proveedor (por ejemplo, un pedido del cliente con subpedidos por proveedor), aunque en el piloto haya uno solo.
- El catálogo debe estar pensado para **buscar y comparar** entre proveedores (categorías, marcas, referencias).
- Cada proveedor administra lo suyo (productos, precios, stock y sus pedidos) sin ver lo de los demás.
- Las integraciones con redes sociales y anuncios (Meta, WhatsApp) y las automatizaciones son de **fases posteriores**,
  pero el catálogo debe poder exportarse y publicarse (por ejemplo, como feed de productos).

### Visión a largo plazo (documento "MarketPlace Centralizado")

**El problema.** El mercado B2B colombiano está fragmentado:

- Los proveedores pequeños y medianos son invisibles y no llegan a nuevos compradores.
- Los compradores nuevos o en crecimiento no saben a quién comprarle ni encuentran el equilibrio entre precio, calidad, cercanía y tiempo de entrega.
- Cuando se acaba el stock con urgencia, terminan comprando a proveedores lejanos y se pierden ventas.
- Las grandes empresas venden por marca, no por eficiencia.
- No hay transparencia real de stock, precios ni disponibilidad.

**La propuesta.** Un **ecosistema B2B** (no solo una app) que centraliza oferta, demanda, stock,
logística y servicios empresariales. La plataforma no es un marketplace pasivo: hace **intermediación activa**,
es decir, define promociones, aplica descuentos por volumen, prioriza proveedores estratégicos y optimiza la rotación de inventario.

> "Conectamos oferta y demanda B2B en tiempo real, reduciendo costos, tiempos y dependencia de grandes intermediarios."

**Módulos de la visión completa:**

| Módulo | Qué incluye |
|---|---|
| Marketplace B2B | Los proveedores suben productos, precios y stock en tiempo real. Los compradores compran al por mayor y filtran por precio, cercanía, tiempo de entrega, calidad, categoría y rating. |
| Intermediación inteligente | Promociones, descuentos por volumen, priorización de proveedores y comisión por transacción. |
| Logística híbrida | Bodegas por ciudad o región, stock para urgencias, transporte B2B (propio, de terceros o híbrido) y entregas el mismo día o al día siguiente. |
| Servicios empresariales | Contabilidad, facturación electrónica, reportes, análisis de demanda, crédito, visibilidad pagada y ventas con IA. |

**Modelo de ingresos:**

- Principal: **comisión por transacción** (porcentaje sobre la venta).
- Complementarios: planes para proveedores (Free: publicación básica; Pro: más visibilidad y reportes; Enterprise: descuentos negociados, logística y soporte), servicios logísticos, servicios contables y, a futuro, crédito.

**Etapas:**

1. **Inicial** (Pasto, Nariño): marketplace simple con registro de proveedores, catálogo y pedidos. Sin bodegas, el stock no es propio y se cobra comisión por venta.
2. **Secundaria**: app móvil, rankings por desempeño, descuentos automáticos, datos de demanda, primeros contratos exclusivos y logística tercerizada.
3. **Infraestructura**: microbodegas, stock rápido, transporte propio, crédito y factoring.
4. **Plataforma financiera**: contabilidad integrada, impuestos, préstamos y cashflow como servicio.

**Clientes objetivo:** ferreterías, tiendas, restaurantes, constructoras, mayoristas y distribuidores regionales.
**Proveedores:** fabricantes y distribuidores de todos los tamaños.
Hay una idea anotada para un sector futuro: **canasta familiar** con productos ecuatorianos (aprovechando la frontera con Nariño). Por ahora solo es una idea.

### Decisión actual (7 de diciembre de 2026)

**No** arrancar con el marketplace completo. Primero un **MVP con un solo proveedor** (la distribuidora)
vendiendo a sus clientes actuales, y crecer poco a poco.
Regla clave: **el diseño debe soportar varios proveedores desde el día uno** (`proveedor_id` en las tablas).

---

## 2. Reglas del negocio (conocidas hasta hoy)

- **Tienda = catálogo.** Es una sola superficie pública donde se ven los productos de todos los proveedores.
- **Cualquier proveedor puede registrar su negocio** y subir su catálogo para mostrarlo en la tienda.
- **Cada proveedor decide si muestra precios o no.** Si no los muestra, el comprador **contacta directamente** al proveedor
  (cotización o WhatsApp), pero el contacto pasa primero por el sistema. Ver `docs/scope.md`.
- Clientes: ferreterías (B2B).
- **Sin pedido mínimo ni máximo** por ahora. La distribuidora piloto maneja 12 unidades o 1.000.000 COP en la práctica, pero el sistema no lo valida.
- El **stock** es interno de cada distribuidora. El cliente nunca lo ve.
- El precio lo pone el proveedor, y por producto decide si se le suma IVA.
- Login con email o celular. Para enviar un pedido siempre hay que tener cuenta. Una ferretería que la distribuidora registró o importó entra con un **enlace de invitación** de un solo uso (el registro normal nunca se liga a una ferretería existente por teléfono o NIT).
- Los pedidos dependen de la temporada y de cuándo se les acaba el stock a las ferreterías.
- El distribuidor maneja **bonos para clientes**: reglas por producto, categoría o catálogo que abonan un % a una billetera por sucursal. Ver [`docs/bonos.md`](docs/bonos.md).
- Un proveedor tiene **sucursales** (ej.: Ferretería, Distribuidora de ferretería, Distribuidora de comida). Cada una divide catálogo, stock, pedidos, clientes, bonos y contabilidad, y en la tienda es un vendedor aparte. Ver [`docs/contabilidad.md`](docs/contabilidad.md).
- **Datos fiscales del cliente** (los que pide Factus): son de la ferretería y se comparten entre cuentas; los editan ella misma, cualquier cuenta que la tenga como cliente y el superadmin, con auditoría. Faltar datos **no bloquea pedidos**.
- **Condiciones por sucursal**: contado o crédito, plazo (por defecto el de la sucursal, 30 días), cupo y **bloqueo manual** con motivo. Bloqueada, la ferretería no puede enviarle pedidos a esa sucursal y ve el motivo y su WhatsApp.
- **Venta a crédito**: se decide contado o crédito **al confirmar** cada pedido (la condición del cliente es la sugerencia). A crédito nace una **cuenta por cobrar** del pedido (no de la factura: hay ventas que no se facturan electrónicamente) y el plazo corre **desde la entrega**. El contado no crea cuenta por cobrar. Superar el cupo avisa, no bloquea.
- **Cartera**: recibos de caja numerados por sucursal (prefijo configurable, `RC` por defecto), saldo a favor, anulaciones con motivo, estado de cuenta (también en la tienda, con el cupo) e importación de la cartera inicial de Siscontri. **Intereses de mora** (tasa mensual por sucursal o por cliente, nunca sobre la usura que registra el superadmin; se proponen solos y alguien los aprueba) y **pérdida del bono por mora** a los N días vencida (aviso 5 días antes). Todo arranca apagado. Facturación electrónica con **Factus**. Ver [`docs/contabilidad.md`](docs/contabilidad.md).
- **Guía de despacho**: una vigente por subpedido confirmado, numerada por sucursal (prefijo configurable, `GD` por defecto) y con los datos congelados al generarla. **No cambia el estado** del pedido. Se imprime en dos copias; el transportista sin cuenta la abre con un enlace que vence (sin documento del cliente ni precios). La ferretería la ve en *Mis pedidos*. El transportista **reporta la entrega con foto** desde el enlace y la oficina la confirma al marcar entregado; la sucursal decide si la foto es obligatoria.
- **Mostrador**: venta de contado en el punto de la sucursal, **sin bonos**, con el precio de esa sucursal (el cajero solo lo baja). Descuenta el stock **aunque no alcance** (queda anotado el descuadre). Pago en uno o dos medios. Se anula hasta 2 días después; luego, devoluciones.
- **Caja**: una por sucursal, por turnos. Todo el efectivo (ventas, recibos, cobro de pedidos de contado al entregar, egresos) pasa por el turno abierto; sin caja abierta no se recibe efectivo. Cualquiera con Mostrador o Caja registra egresos.
- **Compras**: a un tercero, con factura del proveedor o con **documento soporte** (Factus). La mercancía entra al inventario con su costo; el pago (de contado, por ahora) sale como egreso por lo pagado, después de retenciones. Corrección con **nota de ajuste**. Sin cuentas por pagar todavía.
- **Informes**: ventas (comercial y fiscal), recaudo, caja, egresos y compras, movimientos, cartera al corte, IVA y rechazados, con CSV. Nunca cuentan documentos de prueba. **Vendedores** asignados por cliente y sucursal; la venta copia el suyo.
- Moneda: COP. País: Colombia.

### Pendiente de aclarar con el distribuidor

- Flujo de un pedido paso a paso.
- Cómo maneja precios (¿lista única, precios por cliente, descuentos por volumen?).
- Cómo controla el stock.
- Productos más vendidos y lista de clientes (para tener datos reales de semilla).

> Si una tarea depende de alguna de estas reglas, **pregunta antes de inventarla**.

---

## 3. Alcance del MVP

El scope por versión (piloto, enero y futuro), los roles, el flujo de estados del pedido y las preguntas abiertas
están en **[`docs/scope.md`](docs/scope.md)**. Esa es la fuente de verdad. Si algo de este archivo contradice el scope, manda el scope.

Resumen:

- **Piloto (semana del 28 de dic. de 2026)**: un proveedor y 5 ferreterías. Panel, tienda, carrito, pedidos con negociación y avisos.
- **Sin comisión** por ahora. Los bonos están completos (reglas, billetera, redención, insignias, vencimiento y reporte); ver `docs/bonos.md`.
- **Sucursales y permisos por perfil**: hechos (fase 1 de `docs/contabilidad.md`; detalle en `docs/plan-fase1-sucursales.md`).
- **Datos fiscales, condiciones, bloqueo, importación de clientes e invitaciones**: hechos (fase 2; detalle en `docs/plan-fase2-clientes.md`).
- **Cartera, recibos de caja y saldo a favor**: hechos (fase 3; detalle en `docs/plan-fase3-cartera.md`).
- **Guía de despacho**: hecha (fase 4; detalle en `docs/plan-fase4-despacho.md`).
- **Mostrador y caja**: hechos (fase 5; detalle en `docs/plan-fase5-mostrador-caja.md`).
- **Facturación electrónica con Factus** (Integraciones, facturas, notas crédito y débito): hecha contra un Factus falso (fases 6 y 7; detalle en `docs/plan-fase6-7-facturacion.md`). Falta probarla con el sandbox real.
- **Compras, documento soporte, informes y vendedores**: hechos (fases 8 y 9; detalle en `docs/plan-fase8-9-compras-informes.md`).
- **Intereses de mora, pérdida de bonos por mora y prueba de entrega con foto**: hechos (fase 10; detalle en `docs/plan-fase10-mora-entrega.md`). Con ella queda completo el módulo contable; falta probar Factus con el sandbox real.
- **Hoja de ruta después de la contabilidad**: funciones tomadas de Siscontri (listas de precios por cliente, presentaciones, cotizaciones desde el panel, estado de resultados, cuentas por pagar, inventario, rutas y comisiones) en `docs/retroalimentacion-siscontri.md`; su plan de implementación (fases 11 a 15, más los cierres de la fase 0) en `docs/plan-fases-11-15.md`. Siscontri ya tiene una red B2B propia: es competencia directa.
- El pedido en `en_negociacion` cumple el papel de cotización. Todo contacto pasa por el sistema para que la venta quede registrada.

---

## 4. Stack

Decidido el 9 de diciembre de 2026, después de debatir alternativas:

| Capa | Herramienta | Por qué |
|---|---|---|
| API | **Go** + `chi` (o `net/http`) | Binario único, poco consumo, deploy simple. El desarrollador ya tiene experiencia en Go. |
| Acceso a datos | **pgx + sqlc** | SQL escrito a mano, código tipado generado. **No usar GORM** (ignora valores en cero en updates, esconde el SQL). |
| Migraciones | **goose** | Historial versionado y rollback. Nada de `AutoMigrate`. |
| Base de datos | **PostgreSQL** | Búsqueda de productos con `pg_trgm` y full-text, sin Elasticsearch. |
| Colas y trabajos | **River** (sobre Postgres) | Avisos de WhatsApp, recordatorios y feeds. Se encolan en la misma transacción que el pedido. |
| Caché | **Ninguno en el MVP** | Detrás de una interfaz `Cache` en Go, para enchufar **Redis** cuando haya una medición que lo justifique. Nunca cachear precios ni stock sin invalidación explícita. |
| Tienda/catálogo pública | **Next.js** | SEO por producto y proveedor, páginas para pautas, feed para Meta. Interactiva (filtros, carrito). |
| Panel operativo | **React + Vite** (SPA) | Desarrollo rápido. El panel está detrás de login y no necesita SSR. |
| Notificaciones | WhatsApp | Proveedor de la API por definir. |

Estructura del repositorio: `api/` (Go, ver [`api/README.md`](api/README.md)), `dashboard/` (React + Vite, ver [`dashboard/README.md`](dashboard/README.md)), `shop/` (Next.js, ver [`shop/README.md`](shop/README.md)) y `docs/`.

Reglas de arquitectura:

- **Toda la lógica de negocio y la autenticación viven en la API de Go.** Next.js y el panel son clientes de la API.
  Next.js no accede directamente a la base de datos.
- Auth: sesiones opacas en cookie (no JWT), 2FA con TOTP, permisos por rol (y por perfil para el equipo de una cuenta, limitado a sus sucursales) y auditoría. Ver **[`docs/auth.md`](docs/auth.md)**.
- Seguridad: límites de peticiones, IP real, inyección y entradas. Ver **[`docs/seguridad.md`](docs/seguridad.md)**. Reglas que no se rompen:
  **nunca armar SQL con strings** (todo va por sqlc con parámetros), **todo texto libre pasa por `validacion.Texto`** con su largo máximo,
  **nunca `dangerouslySetInnerHTML`** con datos de usuarios o proveedores, y **todo dominio externo nuevo se agrega a la CSP** del dashboard y la tienda.
- Identidad visual **S.T.A.R** (rojo `#D81706`, negro `#1A1A1A` y blanco, con títulos en **Barlow**, desde el 22 de diciembre de 2026): ver **[`docs/marca.md`](docs/marca.md)**. Sobre el rojo el texto va siempre en **blanco al 100 %** (5,2:1); nada más tenue. Nada de colores sueltos: siempre los tokens.
- **Sistema de diseño**: el dashboard sigue el patrón del admin de Shopify y la tienda el de un marketplace multiproveedor (tipo OnBuy). Toda pantalla nueva
  sigue **[`docs/diseno.md`](docs/diseno.md)** (estructura, botones, estados vacíos, tarjeta y ficha de producto, y reglas de textos).
- Contrato de la API en **OpenAPI**, con los tipos TS generados para los dos frontends (por ejemplo, `openapi-typescript`).

Infraestructura prevista para la etapa inicial (costos bajos, del orden de decenas de USD al mes):

- API de Go en un VPS, Railway o Render (binario o imagen Docker).
- Next.js en Vercel. El panel con Vite como estáticos en Vercel, Netlify o servido por la propia API.
- PostgreSQL administrado.
- Imágenes en S3 o Cloudinary.
- Emails con Resend o SendGrid.
- Pagos (fuera del MVP): Wompi o MercadoPago, que solo cobran comisión. En el piloto se paga por transferencia o como lo maneje hoy el distribuidor.

### Aspectos legales que afectan el diseño

- **Ley 1581 de 2012 (protección de datos personales)**: los datos de clientes requieren consentimiento, finalidad clara y control de acceso.
- La plataforma actúa como **intermediario**: el proveedor sigue siendo quien vende.
- La facturación electrónica (DIAN) se hace con **Factus** detrás de una interfaz `Facturador` en Go; quien factura es cada proveedor o sucursal, con su NIT. Ver `docs/contabilidad.md`.
- Seguridad mínima: control de acceso por rol (admin, proveedor, cliente), backups y SSL.

---

## 5. Modelo de datos

El esquema vive en **[`api/db/migrations/`](api/db/migrations/)** (goose). La primera migración es `00001_init.sql`.

Principios:

- `proveedor_id` en todo lo que pertenece a un proveedor (la **cuenta**). Lo que divide una sucursal lleva además `sucursal_id`, con una llave foránea compuesta `(sucursal_id, proveedor_id) → sucursales (id, proveedor_id)`: productos, subpedidos, "Mis clientes" (`proveedor_clientes`), reglas de bono, bonos y movimientos de la billetera.
- La **sucursal** es el vendedor en la tienda: nombre, slug, ciudad, WhatsApp y visibilidad de precios salen de `sucursales`. Toda cuenta tiene una sucursal principal (que hereda su slug y no se desactiva).
- Un pedido se divide en **subpedidos por sucursal** (`pedidos_proveedor`), y el estado vive en el subpedido.
- Las consultas del panel filtran por `proveedor_id` de la sesión **y** por las sucursales del usuario (`Sesion.SucursalesVisibles`). Lo de otra cuenta u otra sucursal responde **404**.
- `detalle_pedido` **copia** el SKU, el nombre, el precio estándar y el IVA al momento del pedido, más el **precio acordado** en la negociación.
- Montos en COP como `bigint`. El precio estándar se guarda **sin IVA**, y el IVA es por producto (0, 5 o 19).
- El stock se mueve manualmente y cada cambio queda en `movimientos_stock`. Nunca se expone al cliente.
- Los productos no se borran, se desactivan.
- Los cambios de estado quedan en `pedido_eventos`.
- Los cambios al esquema se hacen con **una migración nueva**. Nunca se edita una migración ya aplicada.
- Teléfonos siempre en **E.164 con código de país** (`+573001234567`). La API los normaliza y la base de datos rechaza cualquier otro formato.
- El documento del cliente es único por **tipo y número** (`clientes_documento_key`); el DV lo calcula la API (`platform/documento`). El municipio es el código DANE de la tabla `municipios`.
- Las condiciones comerciales (forma de pago, plazo, cupo y bloqueo) viven en `proveedor_clientes`, por sucursal.
- Los tokens (sesiones, invitaciones y enlaces de guía) nunca se guardan en claro: solo su hash SHA-256.
- Una guía de despacho guarda en `datos` (jsonb) la **copia fija** del cliente, la entrega, las líneas y los totales: no se recalcula al mostrarla.
- El total de un pedido lo calcula **solo la API** (`pedidos.CalcularTotales`); los frontends muestran lo que devuelve. Se congela en la cuenta por cobrar al confirmar a crédito.
- El **saldo** de una cuenta por cobrar y el saldo a favor **nunca se guardan**: se suman sus movimientos (`movimientos_cartera`, `movimientos_saldo_favor`), que son de **solo inserción** (un trigger rechaza `UPDATE` y `DELETE`). Las escrituras de cartera de un cliente en una sucursal se serializan con `pg_advisory_xact_lock`.
- Las fechas de cartera y caja (vencimiento, pago, corte, movimientos) son **días** en hora de Colombia (`platform/fecha`); los frontends las muestran en UTC para que no se corran un día.
- El dinero de la caja y de las cuentas bancarias vive en `movimientos_caja`, de **solo inserción**; el saldo se suma. Toda entrada o salida pasa por `caja.Registrar` (en efectivo bloquea el turno abierto y no deja salir más de lo que hay).
- El stock **solo** puede quedar negativo por el mostrador; `stock.Registrar` sigue sin dejarlo bajar de cero.
- Los soportes de egresos son **privados** (`archivos.Privado`, `SOPORTES_DIR`): nunca se sirven como estáticos, solo por la API con sesión y permiso.
- El documento soporte y la nota de ajuste viven en `documentos_electronicos` (con `tercero_id` en lugar de `cliente_id`). Una compra mueve stock y caja al registrarse; descartar su documento soporte la revierte.
- Los **intereses de mora** viven en `intereses_mora`: una propuesta abierta por cuenta que la tarea (`internal/mora`, cada hora, con candado de Postgres) recalcula; aprobados suben la cuenta con una nota débito concepto 1 (si hay factura de producción) o un movimiento `intereses`. Son simples: nunca corren sobre intereses.
- Las **fotos de entrega** (`entregas_subpedido`) van al almacenamiento privado, como los soportes.
- Los informes se calculan al vuelo con SQL (`db/queries/informes.sql`, `internal/informes`); no hay tablas de resumen.

---

## 6. Cómo trabajar en este repo

El desarrollador **prefiere escribir él mismo sus planes, su modelo de datos y sus tests**.
El rol de la IA es principalmente **revisar, criticar y proponer**, no hacerlo todo.

- Antes de generar código grande, **propón y espera aprobación**.
- Al revisar, señala riesgos concretos: casos borde, reglas de negocio faltantes, problemas multiproveedor.
- Prioriza lo **simple que funcione** para el piloto por encima de la arquitectura ideal.
- **No hagas commits ni push.** El desarrollador versiona y sube el código.
- **No agregues** líneas `Co-Authored-By` ni ninguna atribución a una IA en commits, PRs o archivos.
- Idioma: **español** para documentación, comentarios y comunicación. Los nombres en el código siguen la convención que se defina (tablas en español, según el modelo de arriba).
- No incluyas datos reales de clientes, precios ni secretos en el repositorio. Usa `.env` (ya ignorado).
- El concepto del negocio es **confidencial** (los cofundadores firmaron una declaración de confidencialidad). No lo copies a servicios externos, issues públicos ni documentación pública.

### Métricas que importan (para diseñar qué datos guardar)

Volumen de transacciones, retención de proveedores y clientes, tiempo de rotación de stock y frecuencia de recompra.
