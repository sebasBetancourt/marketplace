# Scope del proyecto

Qué entra en cada versión y qué queda para después. El esquema de datos está en
[`db/migrations/00001_init.sql`](../db/migrations/00001_init.sql).

Última actualización: 9 de diciembre de 2026.

---

## Roles

| Rol | Qué ve y qué hace |
|---|---|
| `superadmin` | Todo: todos los proveedores, productos, stock, clientes y pedidos. |
| `proveedor` | Su distribuidora: sus productos con detalle (precio, IVA, stock) y sus pedidos. |
| `operador_pedidos` | Gestiona pedidos. Puede estar ligado a una distribuidora o no. |
| `cliente` | Ferretería registrada: catálogo, carrito propio, pedidos y su historial. |
| Público (sin sesión) | Catálogo sin precios (salvo que el proveedor los haga públicos). Carrito en localStorage. |

Visibilidad de precios por proveedor: `publico`, `registrados` u `oculto`.
El stock **nunca** lo ve el cliente.

## Flujo de un pedido

```
carrito ─► pendiente ─► en_negociacion ─► confirmado ─► entregado
               │              │               │
               ├─► cancelado (cliente)        └─► sin_stock (por definir)
               ├─► rechazado (proveedor)
               └─► fallido (error técnico)
```

1. El cliente envía su carrito. Se crea un `pedido` y **un subpedido por proveedor**.
2. El proveedor (o un operador) habla con el cliente y define el precio y los detalles. El **precio acordado** puede
   subir o bajar frente al precio estándar del producto.
3. El proveedor marca **manualmente** si la compra se hizo (`confirmado`) o no.
4. El stock se descuenta **manualmente**. Cada movimiento queda registrado y, si es por un pedido, ligado a él.
5. Aviso de stock: si un subpedido pide más unidades de las que hay en stock, el panel lo muestra.
   Se calcula al consultar, no se guarda.

Cada cambio de estado queda en `pedido_eventos` (quién, cuándo, de qué estado a cuál).

---

## v0: Piloto (semana del 28 de diciembre de 2026)

Un solo proveedor (la distribuidora de Cristian) y 5 ferreterías.

**Accesos**
- Login con email y contraseña. Sesiones en la base de datos.
- El superadmin crea al proveedor. El proveedor (o el superadmin) crea las cuentas de las 5 ferreterías.
  Todavía no hay registro abierto.

**Panel (React + Vite)**
- Productos: crear, editar, desactivar e importar por CSV.
- Precio estándar, IVA por producto (0 %, 5 % o 19 %) y mínimo de unidades.
- Stock con ajustes manuales e historial.
- Configuración del proveedor: visibilidad de precios y pedido mínimo.
- Bandeja de pedidos: ver, cambiar estado, poner el precio acordado y ver el aviso de stock.

**Tienda (Next.js)**
- Catálogo por categorías, búsqueda y página de producto, con o sin precio según el proveedor.
- Carrito en la base de datos para clientes registrados y en localStorage para anónimos (se une al iniciar sesión).
- Envío del pedido con validación del mínimo **por producto** (12 unidades en el piloto).
- "Mis pedidos" con el estado.

**Avisos**
- Al proveedor le llega un aviso de pedido nuevo. En el piloto es por email o Telegram, porque la API oficial
  de WhatsApp requiere verificar el negocio en Meta. La verificación se inicia en paralelo.
- Link `wa.me` para que el cliente y el proveedor hablen sobre el pedido.

## v1: Enero de 2027

- Avisos por la API oficial de WhatsApp, con colas en River.
- Recordatorios de recompra.
- Precios por cliente (un ajuste sobre el precio estándar, relacionado con el cliente).
- Registro abierto de proveedores con verificación por parte del superadmin.
- Carrito y checkout con varios proveedores (el modelo ya lo soporta).

## Futuro (sin fecha)

- **Venta a crédito** y plazos de pago.
- **Bonos** para clientes.
- **Comisión** de la plataforma por transacción (agregar `comision_pct` al proveedor y una copia en el subpedido).
- Feed de catálogo para Meta, pautas y anuncios desde el sistema.
- Pagos en línea (Wompi o MercadoPago).
- Rankings de proveedores, app móvil o PWA, logística.
- Redis para caché, si una medición lo justifica.
- Facturación electrónica (DIAN).

## Lo que se descartó

- **Tabla de leads o cotizaciones separada.** El pedido en estado `en_negociacion` *es* la cotización.
  Esto obliga a que el contacto con el proveedor pase por el sistema, así que la venta queda registrada.

---

## Preguntas abiertas

1. **`sin_stock`**: ¿es un estado de todo el subpedido o una marca por producto dentro del pedido? Si un pedido
   tiene 10 productos y falta 1, ¿cómo debe verse? (El esquema lo tiene como estado mientras tanto.)
2. **Pedido mínimo**: 12 unidades por producto. ¿El 1.000.000 COP también aplica? ¿Basta con cumplir una de las
   dos reglas o deben cumplirse ambas?
3. **Precio para registrados**: ¿la ferretería registrada ve el precio estándar antes de negociar, o la
   distribuidora de Cristian va a usar `oculto`?
4. **Precio estándar con o sin IVA**: el esquema asume **sin IVA**, y el IVA se suma aparte. ¿Así lo maneja Cristian?
5. **Login**: ¿email o número de celular? Muchas ferreterías quizá prefieran celular.
6. **`operador_pedidos` sin distribuidora**: ¿significa que ve los pedidos de *todas* las distribuidoras (un operador
   de la plataforma), o siempre debe estar ligado a una?
7. **Anónimos**: ¿pueden enviar un pedido sin registrarse, o al enviar se les pide crear la cuenta? (Se asumió lo segundo.)
