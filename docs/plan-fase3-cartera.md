# Plan de implementación — Fase 3: cartera, recibos de caja y saldo a favor

Fase 3 de [`contabilidad.md`](contabilidad.md) (secciones 6, 7 y 14). **Borrador del 17 de diciembre de 2026, para
revisión** del desarrollador antes de escribir código.

## Supuesto de partida

La facturación electrónica con Factus llega en las fases 6 y 7. Para que la cartera sirva desde ya, **la cuenta por
cobrar nace del subpedido confirmado** (un documento interno), no de la factura. Cuando exista la factura, la cuenta
se liga a ella (`factura_id`) y, si el total de la factura difiere por redondeo, se ajusta con una nota. Esto está
**por confirmar con Cristian**.

## Qué entrega esta fase

1. **Cuentas por cobrar** por sucursal: una por cada subpedido confirmado, con su total congelado, vencimiento y saldo.
2. **Contado o crédito en cada pedido**: se decide al confirmar; la condición del cliente (fase 2) es la sugerencia.
3. **Cupo**: usado y disponible por cliente y sucursal; superarlo **avisa, no bloquea**.
4. **Recibos de caja** numerados por sucursal (`RC-0001`): un pago se aplica a una o varias cuentas; lo que sobra va a
   saldo a favor. Se anulan con motivo, nunca se borran. **Recibo de pago final** cuando una cuenta llega a cero.
5. **Saldo a favor**: excedentes y anticipos; se aplica a otra cuenta o se devuelve.
6. **Cuentas bancarias** de la cuenta o de cada sucursal, para saber a dónde entró cada transferencia.
7. **Vistas**: cartera por edades, estado de cuenta por cliente (imprimible) y, en la tienda, el estado de cuenta de
   la ferretería con cada sucursal.
8. **Cartera inicial**: importación por CSV de las facturas pendientes y saldos a favor de Siscontri a una fecha de
   corte.

**No entra**: intereses de mora y pérdida de bonos por mora (fase 10), notas crédito y débito (fase 7), egresos de
caja (fase 5; aquí la devolución de saldo a favor solo se registra), facturas (fases 6 y 7).

## Hallazgo: el total del pedido hoy no tiene una sola fuente

El total con IVA lo calculan los frontends, con redondeos distintos:

- **Tienda** (`DetalleMiPedido.tsx`): reparte el bono por línea y redondea el IVA línea por línea.
- **Panel** (`SubpedidoPage.tsx`): redondea el IVA por unidad y después prorratea el descuento sobre el IVA total.

Con varios productos y bono pueden diferir en algunos pesos. Una cuenta por cobrar necesita **un total**: esta fase
mueve el cálculo a la API (`pedidos.Totales`), lo **congela al confirmar** y los dos frontends pasan a mostrar lo que
devuelve la API.

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | La cuenta por cobrar nace al **confirmar** el subpedido (supuesto de arriba). El pedido confirmado ya no se cancela, así que la cuenta solo se **anula** a mano, con motivo y sin abonos vigentes. | Es el momento en que el precio queda fijo y en que se facturará (decisión de `contabilidad.md`). |
| D2 | **Toda** venta confirmada crea cuenta, también la de **contado** (vence el mismo día). El recibo la salda. | "Los pagos de contado también generan su recibo, para que el recaudo cuadre". Una sola forma de ver lo que falta por cobrar. |
| D3 | El **saldo nunca se guarda**: total + movimientos (abonos y reversiones) en un historial de **solo inserción** (trigger como el de `auditoria`). | Regla de `contabilidad.md`; evita descuadres. |
| D4 | El estado **vencida** se calcula (vence antes de hoy y saldo > 0), no se guarda. Hoy = fecha de Colombia (`America/Bogota`). | Sin tarea diaria; nunca queda desactualizado. |
| D5 | El **plazo corre desde la confirmación**. | Allí se facturará; lo usual es contar desde la fecha de la factura. |
| D6 | **Totales congelados** en la cuenta: subtotal, descuento (bono aplicado), IVA y total, calculados en Go con una sola regla: el bono se reparte en proporción a cada línea y el IVA se calcula por línea sobre el valor descontado, redondeado al peso. | Una sola fuente; con pruebas unitarias. |
| D7 | Un pago se aplica por defecto **primero a la cuenta que vence antes**; quien lo registra puede cambiar el reparto. Lo que sobra va a **saldo a favor**. Un pago sin cuentas es un **anticipo**. | `contabilidad.md`, sección 7. |
| D8 | **Consecutivo de recibos por sucursal** (`RC-0001`), sin huecos, con una tabla de consecutivos bloqueada al asignar. El prefijo es configurable por sucursal (por defecto `RC`). | Numeración propia por sucursal; un recibo anulado conserva su número. |
| D9 | **Imprimir en el navegador** (vista de impresión) para recibos y estados de cuenta en el piloto, en lugar de generar PDF en la API. | Sin librería de PDF ni plantillas en Go por ahora; "Guardar como PDF" del navegador sirve. |
| D10 | Nuevo módulo de permisos **Cartera** (`cartera:ver`, `cartera:gestionar`). Las **condiciones y el bloqueo** del cliente pasan de `clientes:administrar` a `cartera:gestionar`, como se anunció en la fase 2 (D4). Nuevo perfil sugerido **Cajero** (registra pagos). | El equipo pequeño separa quién vende de quién cobra. |
| D11 | La ferretería ve en la tienda su **estado de cuenta** con cada sucursal (cuentas, abonos, saldo y saldo a favor), **sin el cupo**. | El cupo es una decisión interna del proveedor. Por confirmar. |
| D12 | Pedidos **confirmados antes de la fase 3** no tienen cuenta: en su detalle, botón **Registrar en cartera** (con forma de pago y plazo). La cartera de Siscontri entra por la importación. | No se crean cuentas a ciegas para pedidos viejos. |

## 1. Base de datos (`00012_cartera.sql`)

```
cuentas_bancarias
  id, proveedor_id, sucursal_id NULL (NULL = de toda la cuenta), banco, tipo (ahorros|corriente),
  numero (solo se muestran los últimos 4 en recibos y tienda), titular, activa, creado_en
  FK compuesta (sucursal_id, proveedor_id) → sucursales

consecutivos
  sucursal_id, tipo ('recibo_caja'), siguiente integer   PK (sucursal_id, tipo)

cuentas_por_cobrar
  id, proveedor_id, sucursal_id, cliente_id
  origen ('pedido' | 'saldo_inicial'), pedido_proveedor_id UNIQUE NULL, numero_externo NULL (factura de Siscontri)
  forma_pago ('contado' | 'credito'), fecha date, vence_en date, plazo_dias NULL
  subtotal, descuento, iva, total bigint (congelados; CHECK total = subtotal - descuento + iva)
  anulada_en, anulada_por, motivo_anulacion   (CHECK: van juntos)
  creado_por, creado_en
  CHECK: origen 'pedido' ⇔ pedido_proveedor_id NOT NULL

movimientos_cartera                     -- solo inserción (trigger)
  id, cuenta_id, tipo ('abono' | 'reversion_abono' | 'aplicacion_saldo_favor' | 'reversion_aplicacion'),
  monto bigint (negativo baja el saldo), recibo_id NULL, creado_por, creado_en

recibos_caja
  id, proveedor_id, sucursal_id, cliente_id, prefijo, numero, fecha date, valor bigint > 0,
  medio ('efectivo' | 'transferencia'), cuenta_bancaria_id NULL (obligatoria si transferencia), referencia, notas
  anulado_en, anulado_por, motivo_anulacion, creado_por, creado_en
  UNIQUE (sucursal_id, numero)

movimientos_saldo_favor                 -- solo inserción (trigger)
  id, proveedor_id, sucursal_id, cliente_id,
  tipo ('excedente' | 'anticipo' | 'aplicacion' | 'devolucion' | 'saldo_inicial' | 'reversion'),
  monto bigint (positivo suma), recibo_id NULL, cuenta_id NULL, nota, creado_por, creado_en

sucursales: + prefijo_recibo text DEFAULT 'RC', + fecha_corte_cartera date NULL
```

Índices: cuentas abiertas por `(sucursal_id, cliente_id)` y por `vence_en`; movimientos por `cuenta_id`.
Vista o consulta `saldo_cuenta = total + sum(movimientos)`. Todo con `proveedor_id` y la FK compuesta de sucursal.

## 2. Totales del pedido (Go)

- `pedidos.Totales(lineas, bonoAplicado)` → subtotal, descuento, IVA y total, con la regla de D6. Pruebas unitarias
  con varios IVA (0, 5, 19), descuento que no reparte exacto y redondeos.
- El detalle del subpedido (panel y tienda) devuelve `totales`; los frontends dejan de calcular.
- Al confirmar, los totales se **congelan** en la cuenta por cobrar.

## 3. API

### Confirmar y cartera del pedido

| Ruta | Cambio |
|---|---|
| `POST /pedidos/{id}/estado` | Con `estado: confirmado`, acepta `forma_pago` y `plazo_dias` (sin ellos, la condición del cliente en la sucursal; sin condición, contado). Crea la cuenta en la misma transacción. Responde el aviso de cupo si lo supera (no bloquea). |
| `GET /pedidos/{id}` (panel) | Gana `totales`, `cuenta` (id, saldo, vence_en) y `cupo` (usado, disponible) para el diálogo de confirmar. |
| `POST /pedidos/{id}/cartera` | D12: registrar en cartera un subpedido confirmado o entregado que no tiene cuenta. |

### Cartera (`internal/cartera`, permiso `cartera:ver` / `cartera:gestionar`)

| Ruta | Qué hace |
|---|---|
| `GET /cartera` | Resumen por cliente en la sucursal elegida: saldo, vencido por edades (al día, 1–30, 31–60, 61–90, +90), saldo a favor, cupo usado y disponible. Filtros: vencidos, con saldo a favor, búsqueda. |
| `GET /cartera/clientes/{id}` | Estado de cuenta: cuentas (abiertas y pagadas), movimientos, recibos, saldo a favor. |
| `POST /cartera/cuentas/{id}/anular` | Con motivo; solo sin abonos vigentes. |
| `POST /cartera/recibos` | `{cliente_id, sucursal_id, fecha, valor, medio, cuenta_bancaria_id, referencia, notas, aplicaciones?: [{cuenta_id, monto}], usar_saldo_favor?}`. Sin aplicaciones, reparte por vencimiento. Bloquea las cuentas (`FOR UPDATE`) y el consecutivo. |
| `GET /cartera/recibos/{id}` | Para imprimir: saldo antes y después de cada cuenta. |
| `POST /cartera/recibos/{id}/anular` | Con motivo; inserta las reversiones. Un excedente ya usado impide anular. |
| `POST /cartera/saldo-favor/aplicar` | Aplicar saldo a favor a una cuenta. |
| `POST /cartera/saldo-favor/devolver` | Registrar una devolución (medio, referencia, motivo). |
| `GET /cartera/cuentas/{id}/pago-final` | Recibo de pago final de una cuenta pagada. |
| `GET/POST/PUT /cuentas-bancarias` | Administrar cuentas bancarias (dueño de la cuenta). |
| `POST /cartera/importar?aplicar=` | Cartera inicial (sección 5). |

### Tienda

| Ruta | Qué hace |
|---|---|
| `GET /ferreteria/estado-cuenta` | Por sucursal: cuentas abiertas con vencimiento, abonos y saldo a favor. Sin cupo (D11). |

### Permisos y auditoría

- Migración: amplía el CHECK de `perfiles_permiso` con `cartera:ver` y `cartera:gestionar`; `auth.Modulos` gana
  *Cartera*. Rutas de condiciones y bloqueo pasan a `cartera:gestionar`. Perfil sugerido *Cajero*.
- Auditoría: `cuenta_creada`, `cuenta_anulada`, `recibo_creado`, `recibo_anulado`, `saldo_favor_aplicado`,
  `saldo_favor_devuelto`, `cartera_importada`.

## 4. Pantallas

### Panel

- **Confirmar pedido** (subpedido): diálogo con contado o crédito (sugerido por la condición), plazo, total congelado
  y "Cupo: usado $X de $Y"; si lo supera, aviso amarillo y deja confirmar.
- **Cartera** (menú nuevo): tabla por cliente con saldo, vencido y edades; pestañas *Todos*, *Vencidos*, *Con saldo a
  favor*; tarjetas de resumen (por cobrar, vencido, recaudado este mes).
- **Estado de cuenta** del cliente: cuentas con su estado (al día, vencida, pagada, anulada), movimientos, recibos y
  saldo a favor; botones **Registrar pago** e **Imprimir**. También accesible desde la ficha del cliente.
- **Registrar pago**: valor, fecha, medio, cuenta bancaria, referencia; reparto sugerido editable; muestra cuánto
  queda como saldo a favor. Al guardar, vista del recibo lista para imprimir.
- **Sucursales**: cuentas bancarias, prefijo del recibo y fecha de corte.
- **Importar cartera inicial** (mismo diseño que importar clientes).

### Tienda

- *Mi ferretería* → **Estado de cuenta** con cada proveedor: lo que debe, cuándo vence (resaltado si está vencido),
  abonos y saldo a favor. Imprimible.

## 5. Cartera inicial (Siscontri)

- CSV a una sucursal: `tipo` (`factura` o `saldo_a_favor`), `documento` (de la ferretería), `numero_factura`, `fecha`,
  `vence_en`, `saldo`. La ferretería se busca por documento (debe existir: se importan antes los clientes).
- Cada factura crea una cuenta `saldo_inicial` con total = saldo pendiente; no se reenvía a la DIAN.
- Vista previa sin escribir; aplicar todo o nada; una factura ya importada (mismo número en la sucursal) se omite.
- Plantilla propia hasta tener un archivo exportado de Siscontri.

## 6. Orden de trabajo

1. **Base de datos**: `00012` y sqlc.
2. **Totales en Go** con pruebas unitarias; detalle del subpedido devuelve `totales`; frontends los usan.
3. **Confirmar con forma de pago** → cuenta por cobrar; cupo; registrar en cartera pedidos viejos (D12).
4. **Recibos, saldo a favor y anulaciones** (API), consecutivo y cuentas bancarias.
5. **Permisos**: módulo Cartera y paso de condiciones y bloqueo.
6. **Panel**: confirmar, Cartera, estado de cuenta, registrar pago, impresión, configuración en Sucursales.
7. **Tienda**: estado de cuenta.
8. **Cartera inicial**: importación.
9. **Docs**: `contabilidad.md` (fase 3 ✅), `AGENTS.md`, `auth.md` (módulo Cartera) y `scope.md`.

## 7. Verificación

1. **Totales**: casos con IVA 0, 5 y 19 y bono que no reparte exacto; el panel y la tienda muestran lo mismo que la
   cuenta por cobrar.
2. **Confirmar**: a crédito con plazo de la condición; a contado vence hoy; superar el cupo avisa y confirma; otra
   cuenta u otra sucursal → 404.
3. **Pagos**: un pago reparte primero a la que vence antes; lo que sobra queda a favor; un pago sin cuentas es
   anticipo; dos pagos simultáneos a la misma cuenta no dejan saldo negativo (`FOR UPDATE`); el consecutivo no se
   repite ni deja huecos con pagos simultáneos.
4. **Anular**: un recibo anulado devuelve el saldo y conserva su número; no se anula si su excedente ya se usó; una
   cuenta con abonos no se anula.
5. **Solo inserción**: `UPDATE`/`DELETE` sobre los movimientos fallan.
6. **Edades y vencida**: con fechas manipuladas en la base, cada cuenta cae en su tramo; la fecha es la de Colombia.
7. **Permisos**: *Cajero* registra pagos pero no anula ni cambia condiciones (si así se define); un perfil sin Cartera
   no la ve; las condiciones ya no se editan con solo `clientes:administrar`.
8. **Tienda**: la ferretería ve solo lo suyo, sin cupo; otra ferretería → 404.
9. **Importación**: vista previa sin escribir; todo o nada; repetir el archivo no duplica.
10. Pruebas de las fases anteriores y de bonos siguen pasando. `go vet`, `tsc`, lint y navegador (escritorio y 375 px).

## Riesgos

- **Diferencia con la factura** (fase 6): Factus puede redondear distinto. Se mitiga calculando igual que la DIAN
  (IVA por línea) y ajustando con nota si difiere. Revisar con el contador.
- **Pedidos ya confirmados** antes del despliegue: quedan sin cuenta hasta que alguien use *Registrar en cartera* o
  entren por la importación. Hay que decidir la fecha de corte para no contarlos dos veces.
- **Zona horaria**: "vencida" depende de la fecha; todo se calcula con `America/Bogota`.
- **Saldo a favor de contado**: si la ferretería paga de más en efectivo al recibir, el repartidor debe registrarlo;
  sin eso la cartera no cuadra. Es proceso, no sistema.

## Preguntas para el desarrollador y Cristian

1. 🔴 ¿Confirman que la cuenta por cobrar nace del **pedido confirmado** mientras no haya factura electrónica?
2. ¿La venta de **contado** también crea cuenta por cobrar (D2), que vence el día de confirmación?
3. ¿El plazo corre desde la **confirmación** (D5) o desde la **entrega**?
4. ¿La ferretería ve su **cupo** disponible en la tienda (D11)? Propuesta: no.
5. ¿Quién registra pagos y quién anula? Propuesta: *Cajero* con `cartera:gestionar` registra y anula; si quieren que
   el cajero no anule, se agrega un nivel más.
6. ¿Prefijo `RC` igual para todas las sucursales, o uno por sucursal (`RC-F`, `RC-C`)? Propuesta: configurable, `RC`
   por defecto.
7. ¿Cuál es la **fecha de corte** con Siscontri, y me pueden pasar un archivo de cartera pendiente (anonimizado)?
8. ¿Basta imprimir desde el navegador (D9) o necesitan un PDF que se mande por WhatsApp desde el sistema?
