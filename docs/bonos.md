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
| Quién crea las reglas | El dueño de la cuenta o un miembro del equipo con el permiso `bonos:administrar`, en las sucursales que tiene asignadas. El superadmin solo las ve. |
| A qué aplica una regla | Cada regla es de **una sucursal**: un producto de esa sucursal, una categoría (una principal incluye sus subcategorías) o todo su catálogo. |
| Qué se configura | Alcance, cantidad mínima, porcentaje, vigencia (desde/hasta) y vencimiento del saldo (en días). |
| Cantidad mínima | **Por producto**: cuenta las unidades de una misma línea del pedido, incluso en reglas por categoría. |
| Varias reglas aplican | Gana la más específica (producto > categoría > catálogo) y, empatadas, la de mayor porcentaje. No se suman. |
| Cambios en la regla | Se congela la regla vigente **al enviar el pedido**: el porcentaje que la ferretería vio es el que recibe. |
| Cuándo entra el bono | Al marcar el subpedido como **entregado**. Antes se muestra como "pendiente". |
| Base del cálculo | Valor de la línea **sin IVA**, con el precio acordado (o el estándar si no hubo negociación), menos la parte proporcional del bono redimido en ese pedido. |
| Redondeo | Hacia abajo, al peso. |
| Billetera | **Una por sucursal** (desde el 16 de diciembre de 2026; antes era una por distribuidora). Lo ganado con una sucursal solo se usa en pedidos a ella. |
| Vencimiento | Cada bono ganado vence por separado (`vence_dias` de su regla). Al redimir se gasta primero el que vence antes. |
| Redimir | La ferretería elige cuánto usar al enviar el pedido. Queda **reservado**, se **aplica al confirmar** y se **libera** si el subpedido se cancela o se rechaza. |
| Tope | El descuento no supera el total del subpedido confirmado. El sobrante vuelve a la billetera. |
| Liberado ya vencido | Si un bono vuelve a la billetera después de su fecha de vencimiento, se le dan **7 días** más desde la liberación. |
| Descuento e IVA | El bono es un **descuento comercial antes del IVA**: reduce la base gravable y el IVA se calcula sobre el valor ya descontado. |
| Ajuste manual | La distribuidora puede sumar o restar saldo con un motivo obligatorio, registrado en la auditoría. |

## Modelo de datos (migraciones `00007_bonos.sql` y `00008_bono_evaluado.sql`)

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
- **`pedidos_proveedor`**: `bono_usado` (separado al enviar), `bono_aplicado` (al confirmar), `bono_ganado` (al entregar)
  y `bono_evaluado` (ya se le asignaron reglas). Los subpedidos enviados antes de que existiera el congelamiento
  (`bono_evaluado = false`) se evalúan al entregar con las reglas vigentes en la fecha del pedido.
- Montos en COP como `bigint`. Al reservar se bloquean con `FOR UPDATE` los lotes de esa ferretería con esa
  distribuidora, para que dos pedidos simultáneos no gasten el mismo saldo.

## API

| Ruta | Quién | Qué hace |
|---|---|---|
| `GET /bonos/productos?ids=` | Público | Escalones "desde N und., X %" de cada producto, ya resueltos con la precedencia. Alimenta el aviso del carrito y, en la fase 4, las insignias. |
| `POST /pedidos` con `bonos: [{proveedor, monto}]` | Ferretería | Reserva saldo por distribuidora (slug). 422 `saldo_insuficiente`, o campo `bonos` si supera el valor visible del pedido. |
| `GET /billetera`, `GET /billetera/movimientos` | Ferretería | Saldo, por vencer y pendiente por distribuidora; historial paginado. |
| `GET /bonos/clientes/{id}` | `bonos:ver` | Billetera de un cliente (la distribuidora solo ve la de sus clientes con ella). |
| `POST /bonos/clientes/{id}/ajustes` | Solo `proveedor` | Suma (`monto` > 0) o resta saldo con motivo obligatorio; queda en la auditoría (`billetera_ajuste`). |

Las respuestas de subpedido (tienda y panel) traen `bono: {usado, aplicado, ganado, estimado, lineas}` y cada línea
su `bono_bp`. El `estimado` usa solo precios visibles para quien consulta y descuenta lo reservado o aplicado.

La lógica vive en `api/internal/bonos/billetera.go` (elegir regla, calcular, abonar, usar, devolver) y corre dentro
de la transacción del pedido en `api/internal/pedidos/service.go`.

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

Las cinco fases están hechas (11 de diciembre de 2026).

- **Visibilidad (fase 4)**: el catálogo (`/catalogo/productos`, la ficha e `/catalogo/items`) trae `bono`, los
  escalones vigentes de cada producto. `GET /catalogo/con-bono` alimenta la fila de la portada: primero los
  productos con regla propia y luego por porcentaje. La tienda cachea el catálogo unos minutos, así que un cambio de
  regla tarda eso en verse en las tarjetas (el carrito y el pedido siempre usan la regla vigente).
- **Vencimiento (fase 5)**: `bonos.IniciarVencimiento` corre al arrancar la API y cada hora. Deja en 0 los lotes
  vencidos y registra un movimiento `vencimiento`; es idempotente y usa `SKIP LOCKED`. El saldo ya excluía lo
  vencido por fecha, así que la tarea solo cuadra el historial. Si un lote vencido se devuelve (pedido cancelado o
  rechazado) antes de que pase la tarea, primero se registra lo vencido y solo lo devuelto recibe los 7 días.
  Cuando se monte River, pasa a ser un trabajo periódico.
- **Reporte (fase 5)**: `GET /bonos/reporte?desde&hasta` (por defecto, el mes en curso; máximo un año) y la pantalla
  *Bonos → Reporte*: hoy (saldo que se debe, por vencer en 15 días, reservado) y en el periodo (entregado, usado
  neto de devoluciones, vencido y ajustes), más los 10 clientes con más saldo.

## Pérdida por mora (fase 10)

- Cada sucursal fija los **días vencida** para perder el bono (`sucursales.dias_perdida_bono`; 0 = no se pierde).
- La tarea de `internal/mora` (cada hora) busca las cuentas de pedidos a crédito con saldo, vencidas hace N días o
  más y con bono ganado: reduce sus lotes hasta donde alcance y registra `perdida_por_mora`, **una sola vez** por
  cuenta (`cuentas_por_cobrar.bono_perdido_en`). No se recupera al pagar.
- Aviso desde **5 días antes** del último día para pagar, en el estado de cuenta del panel y de la tienda.

## Pendiente

- El "pendiente por ganar" de *Mi billetera* no descuenta el saldo reservado en esos pedidos (el estimado de cada
  pedido sí). Es una guía.
- Con el módulo contable (`contabilidad.md`): billetera por sucursal y reversión del bono cuando hay devolución con
  nota crédito. En la factura electrónica el
  bono va como descuento comercial antes del IVA (decidido el 15 de diciembre de 2026).
