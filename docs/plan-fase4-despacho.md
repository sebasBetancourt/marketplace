# Plan de implementación — Fase 4: guía de despacho

Fase 4 de [`contabilidad.md`](contabilidad.md) (sección 8). **Borrador del 21 de diciembre de 2026, para revisión** del
desarrollador antes de escribir código.

## Qué entrega esta fase

1. **Guía de despacho** por subpedido confirmado, numerada por sucursal (`GD-0001`), que sirve de recibo de entrega:
   - sucursal, número, pedido, fecha;
   - cliente con documento, teléfono, dirección de entrega y **enlace a Google Maps**;
   - productos con cantidad, precio unitario, descuento y total por línea;
   - totales: subtotal (sin descuento), descuento aparte, IVA y total con descuento;
   - **dos firmas**: quien despacha y quien recibe (nombre, cédula y firma).
2. **Versión para el celular** de quien reparte: la misma guía con un botón para abrir Google Maps y otro para
   llamar o escribir al cliente.
3. **Despachos**: la lista de lo que hay que entregar (pedidos confirmados sin entregar), con su guía y su mapa, para
   organizar la salida del día.
4. **Imprimir** desde el navegador, como los recibos (D9 de la fase 3).

**No entra**: la **foto de entrega** que pasa el pedido a *entregado* (fase 10), la guía por **factura parcial**
(fase 6), el transporte con rutas optimizadas y el seguimiento en vivo.

## Lo que ya existe y se reutiliza

- **Ubicación del cliente** (fase 2): coordenadas y `EnlaceMaps()` en `platform/documento`. Sin ubicación, el enlace
  busca la dirección de entrega con el municipio.
- **Totales** del pedido en la API (`pedidos.CalcularTotales`, fase 3): el bono ya se reparte por línea; falta
  devolver ese reparto línea por línea.
- **Consecutivos sin huecos** por sucursal (`consecutivos`, fase 3) y prefijo configurable (como `prefijo_recibo`).
- **Impresión** en el panel: el menú y el fondo no salen (`print:hidden`).
- **Salida de inventario** desde el subpedido (ya existe, manual): la guía la sugiere, no la registra sola.

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | **Una guía vigente por subpedido**, y solo si está **confirmado**. Si algo cambia, se **anula** con motivo y se genera otra (con número nuevo; la anulada conserva el suyo). | Simple para el piloto. La guía por factura parcial llega con la facturación (fase 6). |
| D2 | Generar la guía **no cambia el estado** del pedido: queda registrado *despachado el …, por …* y el pedido sigue *confirmado* hasta que alguien lo marca *entregado* (como hoy). | Agregar un estado *despachado* toca la tienda, los avisos y la cartera. Si lo quieren, se agrega después. Por confirmar. |
| D3 | La guía es un **documento fijo**: al generarla se **congelan** los datos del cliente, la dirección, las líneas y los totales. Imprimirla otro día da lo mismo aunque la ficha cambie. | Es un comprobante firmado: no puede cambiar después. |
| D4 | **Enlace de Google Maps**: con la ubicación del cliente, `…/maps/search/?api=1&query=lat,lng`; sin ella, la búsqueda de la dirección de entrega con el municipio y "Colombia". | Es un enlace, no un mapa incrustado: la CSP no cambia (como dice `contabilidad.md`). |
| D5 | **Quien reparte** la ve en el **panel**, con su usuario (perfil *Despachador*), en una vista pensada para el celular. | Ya hay usuarios, perfiles y sucursales por usuario; no se expone la dirección ni el teléfono del cliente sin sesión. Por confirmar si necesitan un enlace para un transportista externo (ver preguntas). |
| D6 | **Datos del despachador** en la guía: nombre (el usuario que la genera, editable) y, opcionales, cédula, vehículo y placa. | `contabilidad.md` lo dejó por confirmar; se proponen los cuatro, solo el nombre obligatorio. |
| D7 | Numeración `GD-0001` por sucursal, **prefijo configurable** con `GD` por defecto (igual que los recibos). | Consistente con la fase 3. |
| D8 | **Permisos**: generar y anular la guía con `pedidos:gestionar`; verla con `pedidos:ver`. Los datos de contacto del cliente en la guía siguen la regla de Ley 1581 del pedido: sin *Clientes (ver)*, no salen teléfono ni documento. | Despachar es parte de gestionar el pedido; no hace falta un módulo nuevo. |
| D9 | La **ferretería** ve en *Mis pedidos* "Despachado el …" con el número de guía. No ve la guía completa en la tienda. | La recibe impresa al entregarle; en la tienda basta saber que salió. Por confirmar. |

## 1. Base de datos (`00013_despacho.sql`)

```
guias_despacho
  id, proveedor_id, sucursal_id, subpedido_id (pedidos_proveedor), prefijo, numero (UNIQUE por sucursal)
  despachador_nombre, despachador_cedula NULL, vehiculo NULL, placa NULL
  datos jsonb  -- copia fija: cliente (razón social, documento, teléfono), dirección de entrega, municipio,
               --              enlace de Maps, líneas (producto, SKU, cantidad, precio, descuento, IVA, total) y totales
  notas NULL
  anulada_en, anulada_por, motivo_anulacion   (CHECK: van juntos)
  creado_por, creado_en
  UNIQUE parcial: una guía vigente (no anulada) por subpedido
  FK compuesta (sucursal_id, proveedor_id) → sucursales

consecutivos: el CHECK de tipo admite 'guia_despacho'
sucursales: + prefijo_guia text NOT NULL DEFAULT 'GD' (1 a 6 letras o dígitos)
```

## 2. Totales por línea (Go)

- `pedidos.CalcularTotales` devuelve también, por línea, el **descuento** que le tocó del reparto, la base, el IVA y
  el total (hoy solo los suma). Las pruebas existentes no cambian; se agregan las de las líneas (la suma de las líneas
  es igual a los totales).

## 3. API

| Ruta | Permiso | Qué hace |
|---|---|---|
| `POST /pedidos/{id}/guia` | `pedidos:gestionar` | `{despachador_nombre, despachador_cedula, vehiculo, placa, notas}`. Solo confirmado y sin guía vigente. Congela los datos y numera (`GD-0001`). |
| `GET /pedidos/{id}/guia` | `pedidos:ver` | La guía vigente (o 404). El detalle del subpedido gana `guia` (número, fecha, despachador) para el botón. |
| `GET /guias/{id}` | `pedidos:ver` | Una guía (también anulada) para imprimir o ver en el celular. |
| `POST /guias/{id}/anular` | `pedidos:gestionar` | Con motivo. Deja generar otra. |
| `GET /despachos?sucursal=&estado=` | `pedidos:ver` | Confirmados sin entregar: cliente, municipio, total, enlace de Maps, guía (si hay) y antigüedad. Pestañas *Sin guía*, *Con guía*. |
| Tienda: `GET /pedidos/mios/{id}` | — | Cada subpedido gana `despachado: {fecha, guia}` o `null`. |
| Sucursales | `sucursales:administrar` | `prefijo_guia` (opcional al editar). |

Auditoría: `guia_creada`, `guia_anulada`.

## 4. Pantallas

### Panel

- **Subpedido confirmado**: botón **Generar guía de despacho** (formulario corto con el despachador, prellenado con
  el usuario). Con guía: "Despachado el … · GD-0001" con *Ver guía*, *Imprimir* y *Anular*. Sugerencia: "¿Registrar la
  salida de inventario?" con el atajo que ya existe.
- **Guía** (`/guias/:id`): imprimible en carta (sin menú), con las dos firmas al pie. En el celular: arriba, **Abrir en
  Google Maps**, **Llamar** y **WhatsApp**; abajo, los productos y los totales; al final, *Marcar como entregado* (si
  tiene el permiso).
- **Despachos** (menú, con `pedidos:ver`): lista por sucursal de lo confirmado sin entregar, con municipio, dirección,
  total, guía y botón de Maps. Filtros *Sin guía* y *Con guía*.
- **Sucursales**: prefijo de la guía, junto al de los recibos.

### Tienda

- *Mis pedidos*: "Despachado el 22 de diciembre · Guía GD-0012" en el subpedido.

## 5. Orden de trabajo

1. **Base de datos**: `00013` y sqlc.
2. **Totales por línea** con pruebas.
3. **API**: generar, ver, anular, despachos, prefijo y `despachado` en la tienda. OpenAPI.
4. **Panel**: botón y formulario, guía imprimible y vista para el celular, Despachos, prefijo en Sucursales.
5. **Tienda**: "Despachado" en *Mis pedidos*.
6. **Docs**: `contabilidad.md` (fase 4 ✅ y lo que quede por confirmar), `AGENTS.md`, `auth.md` y `scope.md`.

## 6. Verificación

1. **Guía**: solo de un subpedido confirmado; una vigente; la segunda da 409; anulada, se genera otra con número
   nuevo; el consecutivo no salta con guías simultáneas.
2. **Copia fija**: cambiar la dirección o el teléfono del cliente después no cambia la guía.
3. **Totales**: las líneas suman los totales del pedido; con bono, el descuento por línea coincide con el reparto.
4. **Maps**: con ubicación usa las coordenadas; sin ella, la dirección con el municipio.
5. **Permisos**: otra cuenta u otra sucursal → 404; sin *Clientes (ver)*, la guía sale sin teléfono ni documento;
   la tienda solo ve "despachado".
6. **Impresión** en carta y vista en el celular (375 px) en el navegador.
7. Siguen pasando las pruebas de las fases anteriores (bonos, clientes, cartera).

## Riesgos

- **Dirección incompleta**: si la ferretería no tiene ubicación y la dirección es vaga, el enlace de Maps lleva a la
  zona y no a la puerta. Se mitiga pidiendo la ubicación (la tienda ya tiene "Usar mi ubicación actual") y mostrando
  en Despachos "sin ubicación" para completarla.
- **Guía y entrega desfasadas**: como generar la guía no cambia el estado (D2), un pedido puede quedar "con guía" pero
  sin marcar como entregado; la cuenta por cobrar no empieza a vencer. Despachos muestra la antigüedad para detectarlo.
- **Datos personales en papel**: la guía impresa lleva teléfono y documento del cliente; es el mismo dato que hoy
  viaja en la factura física.

## Preguntas para el desarrollador y Cristian

1. ¿Generar la guía **cambia el estado** a un nuevo *despachado* (que la ferretería vea "En camino"), o se queda en
   *confirmado* hasta marcar *entregado* (D2, propuesta)?
2. ¿Quién reparte entra al **panel con su usuario** (D5, propuesta), o necesitan un **enlace sin cuenta** para un
   transportista externo (que venza al entregar)?
3. ¿Qué datos del **despachador** lleva la guía: nombre y cédula, o también vehículo y placa (D6)?
4. ¿Prefijo `GD` configurable por sucursal, como los recibos (D7)?
5. ¿La ferretería debe poder **ver o descargar la guía** en la tienda, o basta con "Despachado el …" (D9)?
6. ¿Imprimen **una copia o dos** (original para el cliente y copia firmada para la distribuidora) en la misma hoja?
