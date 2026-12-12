# Bonos y billetera

Reglas acordadas el 11 de diciembre de 2026. Fuente de verdad del módulo de bonos.

## Qué es

Cada distribuidora define **reglas de bono** sobre sus productos. Cuando una ferretería compra la cantidad mínima,
gana un porcentaje del valor de esa compra. El bono entra a su **billetera con esa distribuidora** y lo puede usar
como descuento en un pedido siguiente a la misma distribuidora.

**Ejemplo:** regla "Martillo EMTOP: desde 12 unidades, 15 %, vence a los 90 días". La ferretería pide 12 martillos
por $300.000 sin IVA. Al entregarse el pedido, gana $45.000, que vencen en 90 días. En su próximo pedido a esa
distribuidora elige usar los $45.000, y se descuentan al confirmar.

## Reglas del negocio

| Tema | Regla |
|---|---|
| Quién crea las reglas | Solo la distribuidora (rol `proveedor`). El operador de pedidos y el superadmin solo las ven. |
| A qué aplica una regla | Un producto, una categoría (una principal incluye sus subcategorías) o todo el catálogo de la distribuidora. |
| Qué se configura | Alcance, cantidad mínima, porcentaje, vigencia (desde/hasta) y vencimiento del saldo (en días). |
| Cantidad mínima | **Por producto**: cuenta las unidades de una misma línea del pedido, incluso en reglas por categoría. |
| Varias reglas aplican | Gana la más específica (producto > categoría > catálogo) y, empatadas, la de mayor porcentaje. No se suman. |
| Cambios en la regla | Se congela la regla vigente **al enviar el pedido**: el porcentaje que la ferretería vio es el que recibe. |
| Cuándo entra el bono | Al marcar el subpedido como **entregado**. Antes se muestra como "pendiente". |
| Base del cálculo | Valor de la línea **sin IVA**, con el precio acordado (o el estándar si no hubo negociación), menos la parte proporcional del bono redimido en ese pedido. |
| Redondeo | Hacia abajo, al peso. |
| Billetera | **Una por distribuidora.** Lo ganado con una distribuidora solo se usa en pedidos a ella. |
| Vencimiento | Cada bono ganado vence por separado (`vence_dias` de su regla). Al redimir se gasta primero el que vence antes. |
| Redimir | La ferretería elige cuánto usar al enviar el pedido. Queda **reservado**, se **aplica al confirmar** y se **libera** si el subpedido se cancela o se rechaza. |
| Tope | El descuento no supera el total del subpedido confirmado. El sobrante vuelve a la billetera. |
| Liberado ya vencido | Si un bono vuelve a la billetera después de su fecha de vencimiento, se le dan **7 días** más desde la liberación. |
| Descuento e IVA | El bono es un **descuento comercial antes del IVA**: reduce la base gravable y el IVA se calcula sobre el valor ya descontado. |
| Ajuste manual | La distribuidora puede sumar o restar saldo con un motivo obligatorio, registrado en la auditoría. |

## Modelo de datos (migración `00007_bonos.sql`)

- **`reglas_bono`**: `proveedor_id`, `nombre`, `alcance` (`producto` | `categoria` | `catalogo`), `producto_id` o
  `categoria_id` según el alcance, `cantidad_minima`, `porcentaje_bp` (puntos básicos: 1500 = 15 %),
  `vigente_desde`, `vigente_hasta`, `vence_dias`, `activa` y auditoría de creación.
- **`bonos`** (lotes): uno por subpedido entregado y regla. Guarda `proveedor_id`, `cliente_id`,
  `pedido_proveedor_id`, `regla_bono_id`, `monto_inicial`, `monto_disponible` y `vence_en`.
- **`bono_usos`**: qué lotes se usaron en cada subpedido y cuánto se devolvió, para poder reintegrarlos.
- **`movimientos_billetera`**: historial de solo inserción (con un trigger como el de `auditoria`). Cada fila es el
  cambio en el saldo disponible: `abono` (+), `uso` (−, al enviar), `devolucion` (+, al cancelar, rechazar o por
  sobrante al confirmar), `vencimiento` (−) y `ajuste` (±), con lote, subpedido, usuario y nota.
  **El saldo es la suma de `bonos.monto_disponible` no vencidos; nunca se escribe a mano.**
- **`detalle_pedido`**: `bono_regla_id` y `bono_bp`, congelados al enviar.
- **`pedidos_proveedor`**: `bono_usado` (separado al enviar), `bono_aplicado` (al confirmar) y `bono_ganado` (al entregar).
- Montos en COP como `bigint`. Al reservar se bloquean con `FOR UPDATE` los lotes de esa ferretería con esa
  distribuidora, para que dos pedidos simultáneos no gasten el mismo saldo.

## Pantallas

**Dashboard (distribuidora)**
- *Bonos*: crear, editar y desactivar reglas, con vista previa ("con 12 und. a $25.000 gana $45.000").
- *Cliente*: saldo, bonos por vencer, historial y ajuste manual.
- *Subpedido*: "Bono reservado" y "Bono a ganar al entregar".
- *Reporte*: emitidos, redimidos, vencidos y saldo pendiente (lo que la distribuidora debe a sus clientes).

**Tienda (ferretería)**
- *Mi billetera*: saldo por distribuidora, pendientes, por vencer e historial.
- Insignia "Gana 15 % en bono desde 12 und." en la tarjeta y la ficha. Aviso en el carrito: "Lleva 3 más y ganas el bono".
- *Enviar pedido*: "Usar mi saldo" por distribuidora.

## Fases

1. Reglas: migración, API y pantalla de reglas en el dashboard.
2. Ganar: congelar la regla al enviar, crear el lote al entregar y mostrar la billetera en la tienda.
3. Redimir: reservar al enviar, aplicar al confirmar, liberar al cancelar o rechazar, y ajuste manual.
4. Visibilidad: insignias en tarjeta y ficha, y aviso en el carrito.
5. Vencimiento y reporte: tarea diaria que registra los vencidos y reporte de saldos.

## Pendiente

- Confirmar con el contador de la distribuidora cómo debe verse el descuento por bono en la factura cuando llegue la
  facturación electrónica (DIAN).
