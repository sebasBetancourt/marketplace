# AGENTS.md — Marketplace B2B Ferretero

Guía para cualquier agente de IA (Claude, Codex, Cursor, etc.) que trabaje en este repositorio.
Estado actual: **fase de concepto**. Aún no hay código.

---

## 1. Qué estamos construyendo

Un sistema de pedidos B2B para una **distribuidora mayorista de ferretería en Pasto, Nariño (Colombia)**
que vende a ferreterías. Hoy todo es físico: el distribuidor toma los pedidos y los entrega en persona,
sin canal digital.

El objetivo inmediato es **digitalizar la toma de pedidos** con las ferreterías que ya son clientes.
El objetivo a largo plazo es convertirlo en un **marketplace B2B multiproveedor** para el gremio ferretero.

### La lógica real del negocio (leer primero)

**Sector:** gremio ferretero. Es el único sector por ahora. La visión multisector de más abajo es a largo plazo.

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
  (cotización o WhatsApp). Ver los riesgos en la sección 3.
- Clientes: ferreterías (B2B).
- Pedido mínimo de la distribuidora piloto: **12 unidades o más**, o **más de 1.000.000 COP**. Debe ser **configurable por proveedor**.
- Los pedidos dependen de la temporada y de cuándo se les acaba el stock a las ferreterías.
- El distribuidor maneja **bonos para clientes**. *Pendiente: cómo se calculan.*
- Moneda: COP. País: Colombia.

### Pendiente de aclarar con el distribuidor

- Flujo de un pedido paso a paso.
- Formas y plazos de pago (¿contado, crédito, a cuántos días?).
- Cómo maneja precios (¿lista única, precios por cliente, descuentos por volumen?).
- Cómo controla el stock.
- Reglas de los bonos.
- Productos más vendidos y lista de clientes (para tener datos reales de semilla).

> Si una tarea depende de alguna de estas reglas, **pregunta antes de inventarla**.

---

## 3. Alcance del MVP

### Incluido

- **Panel operativo** para cada proveedor: productos, precios, stock, la opción de mostrar u ocultar precios, y sus pedidos.
- **Tienda/catálogo pública** con los productos de todos los proveedores, con o sin precio según lo que elija cada uno.
- **Creación de pedidos** (cuando hay precio) con la validación del pedido mínimo del proveedor.
- **Solicitud de cotización o contacto** (cuando no hay precio), **registrada en el sistema** antes de abrir WhatsApp.
- **Aviso por WhatsApp** al distribuidor cuando entra un pedido. El pedido también queda en el panel.
- **Estados del pedido**: `pedido` → `confirmado` → `entregado`.

### Riesgo: precios ocultos y contacto directo

Si el comprador y el proveedor hablan por fuera, **la plataforma no ve la venta y no puede cobrar comisión**.
Por eso todo contacto debe pasar primero por el sistema (cotización o lead registrado con proveedor, cliente y productos),
para poder medir conversiones y atribuir ventas. Pendiente definir cómo se cobra en ese caso (comisión por lead, plan del proveedor, etc.).

### Fuera del MVP (enero de 2027 en adelante)

- Recordatorios de recompra.
- Bonos automáticos.
- Más proveedores (el modelo ya lo soporta, pero sin onboarding de proveedores).
- Pagos en línea, app móvil, rankings y logística.

### Hitos

| Fecha | Hito |
|---|---|
| Semana del 28 de dic. de 2026 | Piloto con 5 ferreterías |
| Enero de 2027 | Recompra, bonos automáticos, más proveedores |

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

Reglas de arquitectura:

- **Toda la lógica de negocio y la autenticación viven en la API de Go.** Next.js y el panel son clientes de la API.
  Next.js no accede directamente a la base de datos.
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
- La facturación electrónica (DIAN) queda para una fase futura. No diseñes nada que la bloquee.
- Seguridad mínima: control de acceso por rol (admin, proveedor, cliente), backups y SSL.

---

## 5. Modelo de datos inicial (conceptual)

Tablas base: `proveedores`, `productos`, `clientes`, `pedidos` y `detalle_pedido`.

Principios:

- `proveedor_id` en `productos`, `pedidos` y donde haga falta, aunque hoy solo exista un proveedor.
- Configuración por proveedor: si muestra precios y cuál es su pedido mínimo (unidades y monto).
- Tablas para las **cotizaciones o leads** cuando el proveedor oculta precios.
- En `detalle_pedido` se guarda el **precio al momento del pedido**, no una referencia al precio actual.
- Montos en COP como enteros (sin decimales flotantes).
- El estado del pedido es un conjunto cerrado de valores.

El esquema definitivo lo escribe el desarrollador. Ver la sección 6.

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
