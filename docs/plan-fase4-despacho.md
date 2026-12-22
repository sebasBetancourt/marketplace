# Plan de implementación — Fase 4: guía de despacho

Fase 4 de [`contabilidad.md`](contabilidad.md) (sección 8). Plan del 21 de diciembre de 2026, con las respuestas del
desarrollador incorporadas (al final). **Hecha el 22 de diciembre de 2026** (los seis pasos, abajo).

## Qué entrega esta fase

1. **Guía de despacho** por subpedido confirmado, numerada por sucursal (`GD-0001`), que sirve de recibo de entrega:
   - sucursal, número, pedido, fecha;
   - cliente con documento, teléfono, dirección de entrega y **enlace a Google Maps**;
   - productos con cantidad, precio unitario, descuento y total por línea;
   - totales: subtotal (sin descuento), descuento aparte, IVA y total con descuento;
   - **dos firmas**: quien despacha y quien recibe (nombre, cédula y firma).
2. **Versión para el celular** de quien reparte: la misma guía con un botón para abrir Google Maps y otro para
   llamar o escribir al cliente. Se abre de dos formas: en el **panel**, con un usuario que puede ver las guías, o con
   un **enlace externo** sin cuenta (para un transportista), que la distribuidora manda por WhatsApp.
3. La **ferretería** ve y descarga su guía en *Mis pedidos*.
4. **Despachos**: la lista de lo que hay que entregar (pedidos confirmados sin entregar), con su guía y su mapa, para
   organizar la salida del día.
5. **Imprimir** desde el navegador, como los recibos (D9 de la fase 3), en **dos copias**: original para el cliente y
   copia para la distribuidora.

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
| D2 | Generar la guía **no cambia el estado** del pedido: queda registrado *despachado el …, por …* y el pedido sigue *confirmado* hasta que alguien lo marca *entregado* (como hoy). | Confirmado por el desarrollador. Un estado *despachado* tocaría la tienda, los avisos y la cartera. |
| D3 | La guía es un **documento fijo**: al generarla se **congelan** los datos del cliente, la dirección, las líneas y los totales. Imprimirla otro día da lo mismo aunque la ficha cambie. | Es un comprobante firmado: no puede cambiar después. |
| D4 | **Enlace de Google Maps**: con la ubicación del cliente, `…/maps/search/?api=1&query=lat,lng`; sin ella, la búsqueda de la dirección de entrega con el municipio y "Colombia". | Es un enlace, no un mapa incrustado: la CSP no cambia (como dice `contabilidad.md`). |
| D5 | **Quien reparte** la abre de dos formas: (a) en el **panel**, con un usuario del módulo *Despachos* (D8), en una vista para el celular; (b) con un **enlace externo** de un solo destino (token de 32 bytes, se guarda solo su hash, como las invitaciones), que la distribuidora genera y manda por WhatsApp. El enlace **deja de servir** al marcar el pedido *entregado*, al anular la guía o a los **7 días**; generar otro anula el anterior. | Respuesta del desarrollador: enlace para un transportista externo y, además, usuarios que vean las guías. |
| D5b | La guía del **enlace externo** muestra lo necesario para entregar: cliente, dirección, teléfono, mapa, productos y cantidades, y el total a cobrar si es de contado. **Sin** el documento del cliente ni los precios por línea. Es una página pública de la **tienda** (`/guia/{token}`), sin índice en buscadores, con el límite de peticiones por IP. | Ley 1581: el transportista solo necesita lo de la entrega. La tienda ya sirve páginas públicas; el panel es solo con sesión. |
| D6 | **Datos del despachador** en la guía: **nombre y cédula** (prellenados con el usuario que la genera, editables) y la **firma** en el papel. | Respuesta del desarrollador. |
| D7 | Numeración `GD-0001` por sucursal, **prefijo configurable** con `GD` por defecto (igual que los recibos). | Respuesta del desarrollador. |
| D8 | **Módulo de permisos *Despachos*** (`despachos:ver`, `despachos:gestionar`): *ver* abre la lista de despachos y las guías (sin ver el resto de pedidos); *gestionar* genera, anula y comparte guías. El dueño los tiene; el perfil de partida *Despachador* los recibe. Quien tiene `pedidos:gestionar` también genera guías desde el pedido. Los datos de contacto en la guía siguen la regla de Ley 1581 del pedido. | Respuesta del desarrollador: un usuario que pueda ver las guías. Así un repartidor no ve precios de otros pedidos ni la bandeja completa. |
| D9 | La **ferretería ve y descarga su guía** en *Mis pedidos* ("Despachado el … · Guía GD-0012" con *Ver guía*), con sus precios; "descargar" es imprimir o guardar como PDF desde el navegador. | Respuesta del desarrollador. |
| D10 | **Dos copias** al imprimir: "Original — cliente" y "Copia — distribuidora", en la misma hoja (media carta cada una) si caben; si no, una por página. | Respuesta del desarrollador. |

## 1. Base de datos (`00013_despacho.sql`)

```
guias_despacho
  id, proveedor_id, sucursal_id, subpedido_id (pedidos_proveedor), prefijo, numero (UNIQUE por sucursal)
  despachador_nombre, despachador_cedula
  datos jsonb  -- copia fija: cliente (razón social, documento, teléfono), dirección de entrega, municipio,
               --              enlace de Maps, líneas (producto, SKU, cantidad, precio, descuento, IVA, total) y totales
  notas NULL
  anulada_en, anulada_por, motivo_anulacion   (CHECK: van juntos)
  creado_por, creado_en
  UNIQUE parcial: una guía vigente (no anulada) por subpedido
  FK compuesta (sucursal_id, proveedor_id) → sucursales

enlaces_guia
  id, guia_id, token_hash bytea UNIQUE, vence_en, anulado_en, creado_por, creado_en
  UNIQUE parcial: un enlace vigente por guía

perfiles_permiso: el CHECK admite 'despachos:ver' y 'despachos:gestionar'; el perfil de partida Despachador los
recibe si nadie lo editó (como hizo 00012 con Cartera)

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
| `POST /despachos/{id}/guia` (id del subpedido) | `despachos:gestionar` o `pedidos:gestionar` | `{despachador_nombre, despachador_cedula, notas}`. Solo confirmado y sin guía vigente. Congela los datos y numera (`GD-0001`). |
| `GET /despachos?sucursal=&guia=con\|sin` | `despachos:ver` | Confirmados sin entregar: cliente, municipio, total, enlace de Maps, guía (si hay) y antigüedad. Pestañas *Sin guía*, *Con guía*. |
| `GET /guias/{id}` | `despachos:ver` o `pedidos:ver` | Una guía (también anulada) para imprimir o ver en el celular. El detalle del subpedido gana `guia` (número, fecha, despachador). |
| `POST /guias/{id}/anular` | `despachos:gestionar` o `pedidos:gestionar` | Con motivo. Anula también su enlace externo. Deja generar otra. |
| `POST /guias/{id}/enlace` | `despachos:gestionar` o `pedidos:gestionar` | Genera el enlace externo (el token se ve una vez; anula el anterior). El panel arma `{tienda}/guia/{token}` y lo manda por WhatsApp. |
| `GET /guias/publica/{token}` | público | La guía para el transportista (D5b). 404 si venció, se anuló o el pedido ya se entregó. Límite por IP. |
| Tienda: `GET /pedidos/mios/{id}` | ferretería | Cada subpedido gana `despachado: {fecha, guia_id, numero}` o `null`. |
| Tienda: `GET /ferreteria/guias/{id}` | ferretería | Su guía, con precios (solo de sus pedidos). |
| Sucursales | `sucursales:administrar` | `prefijo_guia` (opcional al editar). |

Auditoría: `guia_creada`, `guia_anulada`, `guia_compartida` (enlace generado).

## 4. Pantallas

### Panel

- **Subpedido confirmado**: botón **Generar guía de despacho** (nombre y cédula del despachador, prellenados con el
  usuario). Con guía: "Despachado el … · GD-0001" con *Ver guía*, *Imprimir*, *Compartir enlace* y *Anular*.
  Sugerencia: "¿Registrar la salida de inventario?" con el atajo que ya existe.
- **Guía** (`/guias/:id`): imprimible en dos copias (D10), con las dos firmas al pie. En el celular: arriba, **Abrir
  en Google Maps**, **Llamar** y **WhatsApp**; abajo, los productos y los totales; al final, *Marcar como entregado*
  (si tiene `pedidos:gestionar`).
- **Compartir enlace**: genera el enlace externo y abre WhatsApp con el mensaje listo; se puede copiar. Muestra hasta
  cuándo sirve.
- **Despachos** (menú, con `despachos:ver`): lista por sucursal de lo confirmado sin entregar, con municipio, dirección,
  total, guía y botón de Maps. Filtros *Sin guía* y *Con guía*. Es lo que ve un usuario que solo reparte.
- **Sucursales**: prefijo de la guía, junto al de los recibos.

### Tienda

- *Mis pedidos*: "Despachado el 22 de diciembre · Guía GD-0012" con **Ver guía** (imprimible o guardable como PDF).
- **`/guia/{token}`** (pública, sin índice): la guía del transportista (D5b), pensada para el celular, con Maps,
  llamar y WhatsApp. Si el enlace ya no sirve: "Este enlace ya no está disponible".

## 5. Orden de trabajo

1. ✅ **Base de datos**: `00013_despacho.sql` y sqlc. Probada arriba, abajo y arriba: una guía vigente por subpedido
   (se puede generar otra al anular), número único por sucursal, anulación completa (fecha, quién y motivo), un enlace
   vigente por guía, `prefijo_guia` con el mismo CHECK que el de recibos y el tipo `guia_despacho` en los
   consecutivos. El perfil de partida *Despachador* gana `despachos:ver` y `despachos:gestionar` solo si nadie lo
   editó. En `sqlc.yaml`, los modelos se renombran a `GuiaDespacho` y `EnlaceGuia` (sqlc los singulariza en inglés).
2. ✅ **Totales por línea**: `CalcularTotales` devuelve también `Lineas` (valor, descuento del reparto, base, IVA y
   total), que no salen en las respuestas del pedido (`json:"-"`). Prueba nueva: las líneas suman exactamente los
   totales y el bono se reparte como se espera. Siguen pasando las pruebas de totales (5) y confirmar (24).
3. ✅ **API** (`internal/despachos`): generar, ver, anular, despachos, prefijo, enlace externo (7 días), módulo
   *Despachos* y lo de la tienda, en OpenAPI y con los tipos regenerados. Cambios frente a lo planeado: generar va en
   `POST /despachos/{id}/guia` y la guía de la ferretería en `GET /ferreteria/guias/{id}`; sin `clientes:ver` la guía
   oculta el documento del cliente pero deja el teléfono (hace falta para entregar); el rol fijo `operador_pedidos`
   también tiene los dos permisos de despachos. Pruebas: 41 de punta a punta, y siguen pasando bonos, fase 2,
   confirmar, recibos, permisos y tienda.
4. ✅ **Panel** (`features/despachos`): tarjeta *Despacho* en el subpedido (generar con el nombre del usuario
   prellenado, o "Despachado el … · GD-0001" con *Ver guía*); guía en `/guias/:id` con Maps, Llamar y WhatsApp
   arriba, dos copias al imprimir ("Original — cliente" y "Copia — distribuidora", con línea de corte), *Marcar como
   entregado* (con `pedidos:gestionar`), *Compartir enlace* (WhatsApp o copiar, con la fecha de vencimiento) y
   *Anular* con motivo; página *Despachos* en el menú (`despachos:ver`) con pestañas *Sin guía* y *Con guía*, Maps,
   "Cobrar al entregar", "Sin ubicación" y la antigüedad, donde quien tiene Despachos (gestionar) también genera la
   guía sin entrar al pedido; prefijo de la guía en Sucursales.
5. ✅ **Tienda**: en *Mis pedidos*, "Despachado el … · Guía GD-0012" con *Ver guía* (`/mis-pedidos/guias/{id}`, con
   precios, para imprimir o guardar como PDF en dos copias); página pública `/guia/{token}` sin índice, para el
   celular, que se pide desde el navegador (el límite cuenta por la IP de quien la abre) y, si no sirve, dice "Este
   enlace ya no está disponible". Probado en el navegador a 375 px, panel y tienda.
6. ✅ **Docs**: `contabilidad.md` (fase 4 ✅, cómo quedó y lo que falta confirmar), `AGENTS.md`, `auth.md` (módulo
   *Despachos* y auditoría) y `scope.md`.

## 6. Verificación

1. **Guía**: solo de un subpedido confirmado; una vigente; la segunda da 409; anulada, se genera otra con número
   nuevo; el consecutivo no salta con guías simultáneas.
2. **Copia fija**: cambiar la dirección o el teléfono del cliente después no cambia la guía.
3. **Totales**: las líneas suman los totales del pedido; con bono, el descuento por línea coincide con el reparto.
4. **Maps**: con ubicación usa las coordenadas; sin ella, la dirección con el municipio.
5. **Permisos**: otra cuenta u otra sucursal → 404; sin *Clientes (ver)*, la guía sale sin documento (el teléfono
   sí, para entregar); un
   usuario con solo *Despachos (ver)* ve la lista y las guías pero no la bandeja de pedidos; la ferretería solo ve
   las guías de sus pedidos.
6. **Enlace externo**: sirve sin sesión; no trae documento ni precios por línea; deja de servir al entregar, al
   anular, al generar otro y a los 7 días; un token inventado da 404; cuenta en el límite por IP.
7. **Impresión** en dos copias y vista en el celular (375 px) en el navegador, en el panel y en la tienda.
8. Siguen pasando las pruebas de las fases anteriores (bonos, clientes, cartera).

## Riesgos

- **Dirección incompleta**: si la ferretería no tiene ubicación y la dirección es vaga, el enlace de Maps lleva a la
  zona y no a la puerta. Se mitiga pidiendo la ubicación (la tienda ya tiene "Usar mi ubicación actual") y mostrando
  en Despachos "sin ubicación" para completarla.
- **Guía y entrega desfasadas**: como generar la guía no cambia el estado (D2), un pedido puede quedar "con guía" pero
  sin marcar como entregado; la cuenta por cobrar no empieza a vencer. Despachos muestra la antigüedad para detectarlo.
- **Datos personales en papel y en el enlace**: la guía impresa lleva teléfono y documento del cliente (como hoy la
  factura física). El enlace externo los expone a quien lo tenga: por eso no trae el documento ni los precios, vence y
  se anula al entregar.

## Respuestas del desarrollador (21 de diciembre de 2026)

1. Generar la guía **no cambia el estado**: el pedido queda *confirmado* (D2).
2. **Las dos cosas**: un **enlace externo** con la guía para el transportista y **usuarios que puedan ver las guías**
   (D5, D5b, D8).
3. Del despachador, **solo nombre, cédula y firma** (D6).
4. Prefijo **configurable**, `GD` por defecto (D7).
5. La ferretería **ve y descarga** su guía (D9).
6. **Dos copias**: original para el cliente y copia para la distribuidora (D10).
