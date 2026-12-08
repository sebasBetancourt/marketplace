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

### Visión a largo plazo (documento "MarketPlace Centralizado")

Marketplace B2B que gana una comisión por transacción, en etapas:

1. **Inicial**: Pasto y Nariño, sin bodegas propias.
2. **Secundaria**: app móvil y rankings de proveedores.
3. **Infraestructura**: microbodegas.
4. **Plataforma financiera**.

### Decisión actual (7 de diciembre de 2026)

**No** arrancar con el marketplace completo. Primero un **MVP con un solo proveedor** (la distribuidora)
vendiendo a sus clientes actuales, y crecer poco a poco.
Regla clave: **el diseño debe soportar varios proveedores desde el día uno** (`proveedor_id` en las tablas).

---

## 2. Reglas del negocio (conocidas hasta hoy)

- Clientes: ferreterías (B2B). Solo las **ferreterías registradas** ven el catálogo y los precios.
- Pedido mínimo: **12 unidades o más**, o **más de 1.000.000 COP**.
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

- **Panel de administración** para el distribuidor: productos, precios, stock y pedidos.
- **Catálogo** visible solo para ferreterías registradas.
- **Creación de pedidos** con la validación del pedido mínimo.
- **Aviso por WhatsApp** al distribuidor cuando entra un pedido. El pedido también queda en el panel.
- **Estados del pedido**: `pedido` → `confirmado` → `entregado`.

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

- **Node.js + TypeScript**
- **PostgreSQL**
- WhatsApp para notificaciones (proveedor por definir).
- Frontend: por definir. Que sea simple y rápido de entregar.

---

## 5. Modelo de datos inicial (conceptual)

Tablas base: `proveedores`, `productos`, `clientes`, `pedidos` y `detalle_pedido`.

Principios:

- `proveedor_id` en `productos`, `pedidos` y donde haga falta, aunque hoy solo exista un proveedor.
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
