# Plan de implementación — Fase 3: cartera, recibos de caja y saldo a favor

Fase 3 de [`contabilidad.md`](contabilidad.md) (secciones 6, 7 y 14). **Implementada del 17 al 21 de diciembre de 2026**
(pasos 1 a 9), con las respuestas del desarrollador incorporadas (al final).

## Punto de partida (confirmado)

**La cuenta por cobrar nace del pedido**, no de la factura, y así se queda: algunas ventas nunca llevan factura
electrónica. Cuando una venta sí se facture (fases 6 y 7), la cuenta se **liga** a la factura (`factura_id`, opcional)
y, si el total difiere por redondeo, se ajusta con una nota.

## Qué entrega esta fase

1. **Cuentas por cobrar** por sucursal: una por cada subpedido confirmado **a crédito**, con su total congelado. El
   vencimiento se fija **al entregar** (fecha de entrega + plazo).
2. **Contado o crédito en cada pedido**: se decide al confirmar; la condición del cliente (fase 2) es la sugerencia.
   El contado **no** crea cuenta por cobrar (su recaudo va en Caja, fase 5).
3. **Cupo**: usado y disponible por cliente y sucursal; superarlo **avisa, no bloquea**. La ferretería también lo ve.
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
| D1 | La cuenta por cobrar nace al **confirmar a crédito** el subpedido y no depende de la factura. El pedido confirmado ya no se cancela, así que la cuenta solo se **anula** a mano, con motivo y sin abonos vigentes. | Al confirmar el precio queda fijo y la deuda ya compromete el cupo. Hay ventas que nunca se facturan electrónicamente. |
| D2 | El **contado no crea cuenta por cobrar**. Su pago se registra en Caja (fase 5); `contabilidad.md` decía que también llevaba recibo de caja, eso pasa a la fase 5. | Respuesta del desarrollador: la cartera es solo lo que se vende a crédito. |
| D3 | El **saldo nunca se guarda**: total + movimientos (abonos y reversiones) en un historial de **solo inserción** (trigger como el de `auditoria`). | Regla de `contabilidad.md`; evita descuadres. |
| D4 | El estado **vencida** se calcula (vence antes de hoy y saldo > 0), no se guarda. Hoy = fecha de Colombia (`America/Bogota`). | Sin tarea diaria; nunca queda desactualizado. |
| D5 | El **plazo corre desde la entrega**: al confirmar, la cuenta queda **sin vencimiento** ("por entregar"); al pasar el subpedido a *entregado*, `vence_en` = fecha de entrega + plazo. Por entregar ya cuenta en el cupo usado, pero no en las edades de cartera. | Respuesta del desarrollador. La deuda compromete el cupo desde que se confirma. |
| D6 | **Totales congelados** en la cuenta: subtotal, descuento (bono aplicado), IVA y total, calculados en Go con una sola regla: el bono se reparte en proporción a cada línea y el IVA se calcula por línea sobre el valor descontado, redondeado al peso. | Una sola fuente; con pruebas unitarias. |
| D7 | Un pago se aplica por defecto **primero a la cuenta que vence antes**; quien lo registra puede cambiar el reparto. Lo que sobra va a **saldo a favor**. Un pago sin cuentas es un **anticipo**. | `contabilidad.md`, sección 7. |
| D8 | **Consecutivo de recibos por sucursal** (`RC-0001`), sin huecos, con una tabla de consecutivos bloqueada al asignar. El prefijo es **configurable por sucursal** y por defecto es `RC`. | Numeración propia por sucursal; un recibo anulado conserva su número. |
| D9 | **Imprimir en el navegador** (vista de impresión) para recibos y estados de cuenta en el piloto, en lugar de generar PDF en la API. | Sin librería de PDF ni plantillas en Go por ahora; "Guardar como PDF" del navegador sirve. |
| D10 | Nuevo módulo de permisos **Cartera** (`cartera:ver`, `cartera:gestionar`). Las **condiciones y el bloqueo** del cliente pasan de `clientes:administrar` a `cartera:gestionar`, como se anunció en la fase 2 (D4). Nuevo perfil sugerido **Cajero**, con `cartera:gestionar`: registra y anula pagos. | El equipo pequeño separa quién vende de quién cobra. |
| D11 | La ferretería ve en la tienda su **estado de cuenta** con cada sucursal (cuentas, abonos, saldo, saldo a favor) **y su cupo** (usado y disponible). | Respuesta del desarrollador. |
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
  fecha date (confirmación), plazo_dias, entregado_en date NULL, vence_en date NULL
  (NULL = por entregar; CHECK: vence_en = entregado_en + plazo_dias cuando hay entrega)
  factura_id NULL (fase 6: la factura electrónica, si la venta se factura)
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

sucursales: + prefijo_recibo text NOT NULL DEFAULT 'RC', + fecha_corte_cartera date NULL
pedidos_proveedor: + forma_pago text NULL ('contado' | 'credito'; se fija al confirmar, para Caja e informes)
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
| `POST /pedidos/{id}/estado` | Con `estado: confirmado`, acepta `forma_pago` y `plazo_dias` (sin ellos, la condición del cliente en la sucursal; sin condición, contado). A crédito crea la cuenta (sin vencimiento) en la misma transacción y responde el aviso de cupo si lo supera (no bloquea). Con `estado: entregado`, fija `entregado_en` y `vence_en` de la cuenta. |
| `GET /pedidos/{id}` (panel) | Gana `totales`, `cuenta` (id, saldo, vence_en) y `cupo` (usado, disponible) para el diálogo de confirmar. |
| `POST /pedidos/{id}/cartera` | D12: registrar en cartera un subpedido confirmado o entregado que no tiene cuenta. |

### Cartera (`internal/cartera`, permiso `cartera:ver` / `cartera:gestionar`)

| Ruta | Qué hace |
|---|---|
| `GET /cartera` | Resumen por cliente en la sucursal elegida: por entregar, saldo, vencido por edades (al día, 1–30, 31–60, 61–90, +90), saldo a favor, cupo usado y disponible. Filtros: vencidos, con saldo a favor, búsqueda. |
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
| `GET /ferreteria/estado-cuenta` | Por sucursal: cuentas abiertas con vencimiento (o "por entregar"), abonos, saldo a favor y cupo usado y disponible (D11). |

### Permisos y auditoría

- Migración: amplía el CHECK de `perfiles_permiso` con `cartera:ver` y `cartera:gestionar`; `auth.Modulos` gana
  *Cartera*. Rutas de condiciones y bloqueo pasan a `cartera:gestionar`. Perfil sugerido *Cajero*.
- Auditoría: `cuenta_creada`, `cuenta_anulada`, `recibo_creado`, `recibo_anulado`, `saldo_favor_aplicado`,
  `saldo_favor_devuelto`, `cartera_importada`.

## 4. Pantallas

### Panel

- **Confirmar pedido** (subpedido): diálogo con contado o crédito (sugerido por la condición), plazo ("vence N días
  después de entregar"), total congelado y "Cupo: usado $X de $Y"; si lo supera, aviso amarillo y deja confirmar.
- **Cartera** (menú nuevo): tabla por cliente con saldo, vencido y edades; pestañas *Todos*, *Vencidos*, *Con saldo a
  favor*; tarjetas de resumen (por cobrar, vencido, recaudado este mes).
- **Estado de cuenta** del cliente: cuentas con su estado (al día, vencida, pagada, anulada), movimientos, recibos y
  saldo a favor; botones **Registrar pago** e **Imprimir**. También accesible desde la ficha del cliente.
- **Registrar pago**: valor, fecha, medio, cuenta bancaria, referencia; reparto sugerido editable; muestra cuánto
  queda como saldo a favor. Al guardar, vista del recibo lista para imprimir.
- **Sucursales**: cuentas bancarias, prefijo del recibo y fecha de corte.
- **Importar cartera inicial** (mismo diseño que importar clientes).

### Tienda

- *Mi ferretería* → **Estado de cuenta** con cada proveedor: lo que debe, cuándo vence (resaltado si está vencido;
  "por entregar" si aún no llega), abonos, saldo a favor y su cupo disponible. Imprimible.

## 5. Cartera inicial (Siscontri)

- CSV a una sucursal: `tipo` (`factura` o `saldo_a_favor`), `documento` (de la ferretería), `numero_factura`, `fecha`,
  `vence_en`, `saldo`. La ferretería se busca por documento (debe existir: se importan antes los clientes).
- Cada factura crea una cuenta `saldo_inicial` con total = saldo pendiente; no se reenvía a la DIAN.
- Vista previa sin escribir; aplicar todo o nada; una factura ya importada (mismo número en la sucursal) se omite.
- Plantilla propia hasta tener un archivo exportado de Siscontri.
- **Sin prisa**: el corte con Siscontri es en **octubre de 2027**; la idea es tener la importación lista antes de que
  termine el año. El archivo y los datos los pasa el desarrollador después. Por eso es el último paso.

## 6. Orden de trabajo

1. ✅ **Base de datos**: `00012_cartera.sql` y sqlc. Probada arriba, abajo y arriba; el trigger de solo inserción
   rechaza `UPDATE` y `DELETE`; los CHECK de total, origen, medio de pago y anulación funcionan. Incluye el CHECK de
   perfiles con `cartera:ver` y `cartera:gestionar`, y suma el módulo a los perfiles de partida *Cartera* y *Cajero*
   solo si nadie los editó.
2. ✅ **Totales en Go** (`pedidos.CalcularTotales`, 6 pruebas unitarias: varios IVA, reparto del bono con mayor
   residuo, bono mayor que el subtotal, líneas sin precio y montos máximos sin desbordar). El detalle del subpedido
   (panel y tienda) devuelve `totales`; los dos frontends los muestran. En el panel, mientras hay precios sin guardar,
   se ve el subtotal en vivo y "el bono, el IVA y el total se calculan al guardar". Antes de confirmar, el descuento
   es el saldo reservado (la tienda lo muestra como "Total estimado").
3. ✅ **Confirmar con forma de pago** → cuenta por cobrar; cupo; registrar en cartera pedidos viejos (D12).
   - Paquete `internal/cartera` (condición y cupo, `ResolverVenta`, crear cuenta, fijar entrega, estado calculado
     con la fecha de Colombia, `time/tzdata` en el binario). `pedidos` lo usa en la misma transacción del cambio de
     estado: al confirmar fija `forma_pago` y, a crédito, crea la cuenta con los totales congelados; al entregar fija
     `entregado_en` y `vence_en`.
   - Con total cero (el bono lo cubrió todo) no se crea cuenta: no hay nada que cobrar.
   - Superar el cupo no bloquea; queda en la auditoría (`cuenta_creada` con `supera_cupo`).
   - `POST /pedidos/{id}/cartera` (D12) usa las fechas reales de los eventos de confirmación y entrega. Por ahora con
     `pedidos:gestionar`; pasa a `cartera:gestionar` en el paso 5. También en el paso 5: decidir si `condicion` (cupo)
     en el detalle del pedido exige `cartera:ver`.
   - El panel todavía confirma sin diálogo (usa la condición del cliente); el diálogo con contado o crédito, plazo y
     cupo es del paso 6.
   - Pruebas: 24 de punta a punta (`e2e-fase3-confirmar.sh`) y unitarias de `ResolverVenta`, `EstadoCuenta` y `Hoy`;
     siguen pasando bonos, totales, bloqueo y la API de clientes.
4. ✅ **Recibos, saldo a favor y anulaciones** (API), consecutivo y cuentas bancarias.
   - `internal/cartera`: `service.go` (escrituras), `consultas.go` (resumen, estado de cuenta, recibo, pago final) y
     `handler.go`. Rutas `/cartera/*` y `/cuentas-bancarias` como en la sección 3.
   - Cada escritura sobre un cliente en una sucursal toma `pg_advisory_xact_lock(sucursal, cliente)`: pagos y
     anulaciones simultáneos se aplican en orden y ningún saldo queda negativo. El consecutivo usa
     `INSERT … ON CONFLICT DO UPDATE` (la fila queda bloqueada hasta el final; si se deshace, el número vuelve).
   - Anular un recibo revierte sus abonos y el saldo a favor que dejó; si ese saldo ya se usó o se devolvió, 409
     `saldo_favor_usado`. Una cuenta solo se anula si su saldo es igual a su total.
   - Las aplicaciones de saldo a favor todavía no se revierten (el esquema ya tiene `reversion_aplicacion`); se
     agrega si hace falta.
   - Permisos adelantados del paso 5: `cartera:ver` y `cartera:gestionar` en `auth` (dueño: los dos; superadmin:
     ver; equipo: módulo *Cartera* en los perfiles). Las cuentas bancarias las crea y edita quien administra las
     sucursales; los demás ven el número enmascarado (`****1234`).
   - Sucursales: `prefijo_recibo` (1 a 6 letras o dígitos, `RC` al crear) y `fecha_corte_cartera`, opcionales al
     editar (sin ellos se conservan). El panel los manda en `null` hasta el paso 6.
   - Pruebas: 53 de punta a punta (`e2e-fase3-recibos.sh`), incluido el consecutivo con 5 pagos simultáneos y el
     perfil *Cajero*; siguen pasando las de confirmar, bonos y clientes.
5. ✅ **Permisos**: módulo Cartera y paso de condiciones y bloqueo.
   - Condiciones (`PUT /clientes/{id}/condiciones`), bloqueo (`POST /clientes/{id}/bloqueo`) y registrar en cartera
     (`POST /pedidos/{id}/cartera`) piden `cartera:gestionar`. El superadmin recibe 403 (antes 422).
   - La importación de clientes fija condiciones solo con `cartera:gestionar`; sin él, la fila lleva el aviso "Las
     condiciones de pago no se fijaron: necesitas el permiso de Cartera" y queda de contado.
   - El cupo en el detalle del pedido (`condicion.cupo`) solo con `cartera:ver`; sin él va en `null`. La sugerencia
     de contado o crédito sí se ve, porque quien confirma la necesita.
   - Las cuentas nuevas nacen con los perfiles *Cartera* y *Cajero* con `cartera:ver` y `cartera:gestionar`, igual
     que los que actualizó la migración 00012.
   - Panel: las tarjetas de condiciones y bloqueo se editan con `cartera:gestionar`; la ayuda de la importación lo
     explica.
   - Pruebas: 12 de punta a punta (`e2e-fase3-permisos.sh`); en `e2e-fase2-api.sh` el perfil de equipo que edita
     condiciones ahora lleva Cartera. Siguen pasando clientes, importación, confirmar, recibos, bonos y bloqueo.
6. ✅ **Panel**: confirmar, Cartera, estado de cuenta, registrar pago, impresión, configuración en Sucursales.
   - Pedido: "Confirmar" abre contado o crédito (sugerido por la condición), plazo ("corre desde la entrega"), cupo y
     aviso si lo supera. Tarjeta **Pago** con la cuenta (saldo, vencimiento, estado) y, en los pedidos viejos sin forma
     de pago, **Registrar en cartera**.
   - **Cartera** (menú, con `cartera:ver`): tarjetas por cobrar (con lo por entregar), vencido por edades, recaudado
     del mes y saldo a favor; pestañas Todos, Vencidos y Con saldo a favor; búsqueda.
   - **Estado de cuenta** (`/cartera/clientes/:id`, también desde la ficha del cliente): por sucursal, saldo, vencido,
     saldo a favor y cupo; cuentas abiertas (usar saldo a favor, anular sin abonos), pagos, cuentas pagadas y anuladas
     (con su recibo de pago final) y movimientos de saldo a favor (registrar devolución).
   - **Registrar pago**: valor, fecha (no futura), medio, cuenta bancaria (las activas de la cuenta o de la sucursal),
     referencia y notas; reparto sugerido en el mismo orden que la API o elegido a mano; muestra lo que queda a favor.
     Al guardar, abre el recibo.
   - **Recibo** y **pago final** imprimibles (el menú y el fondo no salen al imprimir); anular recibo con motivo.
   - **Cuentas bancarias** (`/cartera/cuentas-bancarias`, dueño): agregar, editar y desactivar.
   - **Sucursales**: tarjeta "Crédito y cartera" con el prefijo del recibo y la fecha de corte (al editar).
   - Revisado en el navegador contra el entorno aislado: cartera, estado de cuenta, pago con reparto sugerido (el
     recibo coincidió), confirmar a crédito y Sucursales; en celular sin scroll horizontal (las tablas se desplazan
     dentro de su tarjeta).
7. ✅ **Tienda**: estado de cuenta.
   - `GET /ferreteria/estado-cuenta` (la ferretería de la sesión, mismo armado que el panel) en `cartera.RoutesTienda`,
     montada junto a las rutas de *Mi ferretería*.
   - Página `/estado-de-cuenta` (menú de la cuenta): por proveedor, lo que debe, lo vencido (con aviso para
     comunicarse), saldo a favor y cupo disponible; compras abiertas con vencimiento ("al entregar empieza el plazo"
     si está por entregar); pagos y compras pagadas plegados; imprimible (encabezado y pie no salen al imprimir).
   - Las fechas de días (vencimiento, pago) se muestran en UTC (`formatoDia`): llegan a medianoche UTC y en hora de
     Colombia saldrían un día antes.
   - Pruebas: 5 de punta a punta (`e2e-fase3-tienda.sh`); revisada en el navegador, escritorio y 375 px.
8. ✅ **Cartera inicial**: importación.
   - `POST /cartera/importar?aplicar=` (multipart `csv` y `sucursal_id`, `cartera:gestionar`). Columnas: `tipo`
     (`factura` o `saldo_a_favor`), `documento` (con o sin DV) o `telefono`, `numero_factura`, `fecha` y `vence_en`
     (AAAA-MM-DD o DD/MM/AAAA) y `saldo` (acepta `$`, puntos y comas). Máximo 5.000 filas.
   - La ferretería debe existir y ser cliente de la sucursal. Una factura ya importada (mismo número en la sucursal)
     o un saldo a favor inicial repetido se omiten: el mismo archivo se puede volver a subir. Con fecha de corte,
     ninguna factura puede ser posterior. Vista previa en una transacción que se deshace; aplicar es todo o nada
     (con errores, 422 con la vista).
   - Panel: `/cartera/importar` (botón *Importar* en Cartera) con plantilla de ejemplo y explicación de columnas.
   - Pruebas: 23 de punta a punta (`e2e-fase3-importar.sh`); revisada en el navegador (vista previa con error,
     aplicar y la factura vencida en Cartera).
   - El mapeo de las columnas del archivo de Siscontri se agrega cuando llegue (corte en octubre de 2027).
9. ✅ **Docs**: `contabilidad.md` (fase 3 ✅), `AGENTS.md`, `auth.md` (módulo Cartera) y `scope.md`.

## 7. Verificación

1. **Totales**: casos con IVA 0, 5 y 19 y bono que no reparte exacto; el panel y la tienda muestran lo mismo que la
   cuenta por cobrar.
2. **Confirmar y entregar**: a crédito crea la cuenta sin vencimiento y suma al cupo usado; al entregar vence en
   entrega + plazo; a contado no crea cuenta; superar el cupo avisa y confirma; otra cuenta u otra sucursal → 404.
3. **Pagos**: un pago reparte primero a la que vence antes; lo que sobra queda a favor; un pago sin cuentas es
   anticipo; dos pagos simultáneos a la misma cuenta no dejan saldo negativo (`FOR UPDATE`); el consecutivo no se
   repite ni deja huecos con pagos simultáneos.
4. **Anular**: un recibo anulado devuelve el saldo y conserva su número; no se anula si su excedente ya se usó; una
   cuenta con abonos no se anula.
5. **Solo inserción**: `UPDATE`/`DELETE` sobre los movimientos fallan.
6. **Edades y vencida**: con fechas manipuladas en la base, cada cuenta cae en su tramo; la fecha es la de Colombia.
7. **Permisos**: *Cajero* registra pagos pero no anula ni cambia condiciones (si así se define); un perfil sin Cartera
   no la ve; las condiciones ya no se editan con solo `clientes:administrar`.
8. **Tienda**: la ferretería ve solo lo suyo, con su cupo; otra ferretería → 404.
9. **Importación**: vista previa sin escribir; todo o nada; repetir el archivo no duplica.
10. Pruebas de las fases anteriores y de bonos siguen pasando. `go vet`, `tsc`, lint y navegador (escritorio y 375 px).

## Riesgos

- **Diferencia con la factura** (fase 6): Factus puede redondear distinto. Se mitiga calculando igual que la DIAN
  (IVA por línea) y ajustando con nota si difiere. Revisar con el contador.
- **Pedidos ya confirmados** antes del despliegue: quedan sin cuenta hasta que alguien use *Registrar en cartera* o
  entren por la importación. Hay que decidir la fecha de corte para no contarlos dos veces.
- **Zona horaria**: "vencida" depende de la fecha; todo se calcula con `America/Bogota`.
- **Entregas que no se marcan**: si un pedido a crédito se entrega y nadie lo pasa a *entregado*, la cuenta nunca
  vence. La vista de Cartera muestra "por entregar" con antigüedad para detectarlo.
- **Contado sin registrar**: hasta la fase 5 (Caja), el recaudo de contado no queda en el sistema.

## Respuestas del desarrollador (17 de diciembre de 2026)

1. La cuenta por cobrar **sale del pedido**, porque algunas ventas no llevan factura electrónica (D1).
2. El pago de **contado no genera** cuenta por cobrar (D2).
3. El plazo corre **desde la entrega** (D5).
4. La ferretería **sí ve su cupo** (D11).
5. El **Cajero** registra y anula pagos (D10).
6. Prefijo del recibo **configurable por sucursal**, con `RC` por defecto (D8).
7. Corte con Siscontri en **octubre de 2027**; la idea es tenerlo antes de que termine el año. El archivo y los datos
   quedan pendientes.
8. Por ahora, **imprimir desde el navegador** (D9).
