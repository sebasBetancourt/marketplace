# Plan de implementación — Fase 1: sucursales y permisos por módulo

Fase 1 de [`contabilidad.md`](contabilidad.md). Plan del 15 de diciembre de 2026, **implementado el 16 de diciembre
de 2026** (pasos 1 a 8). Decisiones tomadas: D4 se mantiene (el campo `proveedor` de la API pública trae la
sucursal), D6 se mantiene (el equipo usa `operador_pedidos`, "Equipo" en el panel) y los datos de contacto de la
ferretería en un pedido solo se ven con *Clientes (ver)*.

## Qué entrega esta fase

1. Un proveedor (cuenta) tiene **varias sucursales**; las cuentas actuales quedan con una sucursal *Principal* y nada
   se rompe.
2. **Productos, stock, pedidos, clientes y bonos pertenecen a una sucursal.**
3. En la tienda, **cada sucursal es un vendedor**: su página, su grupo en el carrito y su subpedido.
4. El dueño de la cuenta crea **perfiles de permisos** (módulos y nivel) y asigna a cada usuario un perfil y las
   **sucursales** que puede ver.
5. El panel tiene un **selector de sucursal** (con "Todas") que filtra todas las pantallas.

Lo contable (datos fiscales, cartera, Factus, etc.) **no** entra aquí: esta fase deja la base para que entre sin
volver a tocar el modelo.

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | **Proveedor = la cuenta** (dueño, usuarios, estado, suspensión). **Sucursal = el vendedor** (nombre, slug, ciudad, dirección, WhatsApp, visibilidad de precios). | En la tienda se compra a una sucursal; la cuenta es quien administra. |
| D2 | `proveedor_id` **se queda** en todas las tablas y se agrega `sucursal_id`, con una **llave foránea compuesta** `(sucursal_id, proveedor_id) → sucursales (id, proveedor_id)`. | Las consultas por cuenta siguen funcionando, y la base de datos impide que un registro quede en una sucursal de otra cuenta. |
| D3 | La sucursal *Principal* de cada cuenta **hereda el slug** del proveedor. | Las URL actuales de la tienda (`/proveedores/{slug}`, `/productos/{slug}/{producto}`) siguen funcionando, y también el SEO. |
| D4 | En la API pública, el campo `proveedor` del catálogo, carrito y pedidos **pasa a traer los datos de la sucursal**, sin renombrarlo. | La tienda casi no cambia. Se documenta en OpenAPI como "vendedor (sucursal)". |
| D5 | SKU y slug del producto son únicos **por sucursal** (hoy, por proveedor). | La misma referencia puede venderse en dos sucursales con su propio precio y stock. |
| D6 | Los miembros del equipo usan el rol existente `operador_pedidos` (en pantalla: **"Equipo"**) con un **perfil**. Sin perfil, conservan los permisos de hoy. | Agregar un valor a un `enum` de Postgres obliga a una migración sin transacción; reutilizar evita ese riesgo. El operador de plataforma (sin proveedor) queda igual. |
| D7 | El dueño (rol `proveedor`) ve **todas** las sucursales y todos los módulos, siempre. | Nadie puede quedar por fuera de su propia cuenta. |
| D8 | Un producto **no se cambia de sucursal** en esta fase. | Mover un producto arrastra stock, reglas de bono y pedidos. Si hace falta, se crea en la otra sucursal. |
| D9 | Solo el dueño crea, edita y desactiva sucursales. Una sucursal no se borra, se **desactiva**: sus productos dejan de verse en la tienda. | Igual que los productos. |

## 1. Base de datos — migración `00009_sucursales.sql`

### Tablas nuevas

```
sucursales
  id, proveedor_id (FK), nombre, slug UNIQUE, ciudad, direccion, whatsapp (E.164), email,
  visibilidad_precios, es_principal bool, activa bool, creado_en, actualizado_en
  UNIQUE (id, proveedor_id)                 -- destino de las FK compuestas
  UNIQUE (proveedor_id) WHERE es_principal  -- una sola principal por cuenta

perfiles_permiso
  id, proveedor_id (FK), nombre, permisos text[], creado_en, actualizado_en
  UNIQUE (proveedor_id, nombre)
  CHECK: permisos ⊆ lista de permisos asignables (también se valida en Go)

usuario_sucursales
  usuario_id (FK), sucursal_id (FK), PRIMARY KEY (usuario_id, sucursal_id)
```

`usuarios` gana `perfil_id bigint NULL REFERENCES perfiles_permiso`.

### Columnas nuevas (`sucursal_id`)

| Tabla | Notas |
|---|---|
| `productos` | `UNIQUE (proveedor_id, sku)` y `(proveedor_id, slug)` pasan a `(sucursal_id, sku)` y `(sucursal_id, slug)`. |
| `pedidos_proveedor` | `UNIQUE (pedido_id, proveedor_id)` pasa a `(pedido_id, sucursal_id)`. |
| `proveedor_clientes` | La llave primaria pasa a `(sucursal_id, cliente_id)`: "Mis clientes" es por sucursal. |
| `reglas_bono` | Las reglas son por sucursal. |
| `bonos`, `movimientos_billetera` | La billetera es por sucursal. |

`movimientos_stock`, `detalle_pedido`, `bono_usos` y `pedido_eventos` **no** necesitan la columna: la sacan de su
producto o su subpedido.

### Orden dentro de la migración

1. Crear `sucursales` e insertar una *Principal* por proveedor, copiando nombre, slug, ciudad, dirección, WhatsApp,
   email y visibilidad de precios.
2. Agregar cada `sucursal_id` como `NULL`, llenarlo con la principal de su proveedor, y pasarlo a `NOT NULL` con su
   FK compuesta.
3. Cambiar las restricciones únicas y la llave de `proveedor_clientes`.
4. Índices: `(sucursal_id, activo)` en productos, `(sucursal_id, estado, creado_en)` en pedidos_proveedor y
   `(sucursal_id, cliente_id)` en bonos.
5. `Down`: revertir en orden inverso. Solo es seguro mientras ninguna cuenta tenga una segunda sucursal; se anota en
   el archivo.

Se prueba sobre una **copia de la base de producción** antes del deploy (el `make release` ya hace el respaldo).

### Datos que siguen en `proveedores`

`nombre` y `nit` (de la cuenta), `estado` y suspensión. `slug`, `ciudad`, `whatsapp` y `visibilidad_precios` quedan
como respaldo hasta la fase 2 y se dejan de leer; se borran en una migración posterior, cuando nada los use.

## 2. Autenticación y permisos (`internal/auth`)

### Sesión

- `Sesion` gana `Permisos []Permiso` y `Sucursales []int64` (`nil` = todas las de la cuenta).
- `BuscarSesionPorToken` trae también los permisos del perfil y las sucursales del usuario, en la misma consulta
  (`LEFT JOIN` y `array_agg`). Los cambios de permisos aplican en la siguiente petición, sin cerrar sesión.
- `Sesion.Puede(p)`:
  - `proveedor`, `superadmin` y `cliente`: como hoy, por rol.
  - `operador_pedidos` **con** perfil: solo los permisos del perfil.
  - `operador_pedidos` sin perfil: como hoy.

### Módulos → permisos asignables

| Módulo | Ver | Gestionar |
|---|---|---|
| Pedidos | `pedidos:ver` | `pedidos:gestionar` |
| Catálogo | `productos:ver` *(nuevo)* | `productos:editar` |
| Stock | `stock:ver` | `stock:ajustar` |
| Clientes | `clientes:ver` | `clientes:administrar` |
| Bonos | `bonos:ver` | `bonos:administrar` |

**No asignables** a un perfil: `usuarios:administrar`, `distribuidora:configurar` y `sucursales:administrar`
*(nuevo)*. Son solo del dueño (D7, D9). Las fases siguientes agregan Facturación, Cartera, Caja, Mostrador, Despacho e
Informes a esta tabla.

`productos:ver` es nuevo porque hoy ver y editar el catálogo son el mismo permiso. Las rutas `GET /productos*`
pasan a pedir `productos:ver` o `productos:editar`.

### Alcance por sucursal

Una función central, para no repetir la regla en cada módulo:

```go
// SucursalesVisibles: nil = todas las de la cuenta; una lista vacía = ninguna.
// Si pedida != nil, verifica que esté permitida y devuelve solo esa.
func (s Sesion) SucursalesVisibles(pedida *int64) ([]int64, error)
```

- **Lecturas**: todas las consultas del panel reciben `sucursal_ids bigint[]` con el filtro
  `(sqlc.narg('sucursal_ids')::bigint[] IS NULL OR x.sucursal_id = ANY(...))`, además del `proveedor_id` que ya
  tienen.
- **Escrituras** (crear producto, mover stock, cambiar estado de pedido, crear regla): la API verifica que la sucursal
  sea de la cuenta **y** esté entre las del usuario. Si no, `404` (como hoy con otra cuenta), nunca `403`, para no
  revelar que existe.
- El parámetro `?sucursal=` de las rutas del panel es el **id** de la sucursal elegida en el selector; sin él, todas
  las permitidas.

### Perfiles de partida

Al crear una cuenta (y en la migración, para las existentes) se crean cuatro perfiles editables. Por ahora solo con
los módulos que existen; las fases siguientes les suman lo suyo:

| Perfil | Permisos en fase 1 |
|---|---|
| Despachador | Pedidos (gestionar), Stock (ver) |
| Cartera | Clientes (ver), Pedidos (ver) |
| Cajero | Catálogo (ver), Stock (ver) |
| Contador | Pedidos (ver), Clientes (ver), Stock (ver), Bonos (ver) |

Los `operador_pedidos` actuales ligados a un proveedor quedan **sin perfil** (permisos de hoy) y con acceso a todas
las sucursales; el dueño los ajusta cuando quiera.

### Auditoría

Nuevas acciones: `sucursal_creada`, `sucursal_editada`, `sucursal_desactivada`, `perfil_creado`, `perfil_editado`,
`usuario_permisos` (perfil o sucursales).

## 3. API por módulo

### Nuevo `internal/sucursales`

| Ruta | Permiso | Qué hace |
|---|---|---|
| `GET /sucursales` | cualquier usuario de la cuenta | Las sucursales que el usuario puede ver (alimenta el selector). |
| `POST /sucursales` | `sucursales:administrar` | Crea (nombre, slug sugerido desde el nombre, ciudad, dirección, WhatsApp, email, visibilidad). |
| `PUT /sucursales/{id}` | `sucursales:administrar` | Edita. El slug se puede cambiar solo si la sucursal no tiene pedidos (evita romper enlaces). |
| `POST /sucursales/{id}/desactivar` y `/activar` | `sucursales:administrar` | La principal no se puede desactivar. |

`/proveedores/mia` ("Mi distribuidora") queda para los datos de la **cuenta**; los datos de vendedor se editan en
cada sucursal.

### Nuevo en `internal/usuarios`

| Ruta | Qué hace |
|---|---|
| `GET/POST /perfiles`, `PUT /perfiles/{id}` | Perfiles de la cuenta. Valida que los permisos sean asignables. Un perfil en uso no se borra. |
| `PUT /usuarios/{id}/permisos` | `{perfil_id, sucursal_ids}`. Solo para usuarios `operador_pedidos` de la propia cuenta. `sucursal_ids` vacío = todas. |

`GET /roles` muestra "Equipo" para `operador_pedidos`.

### Cambios en módulos existentes

| Módulo | Cambio |
|---|---|
| **Productos** | Crear pide `sucursal_id`. Listar y obtener filtran por sucursales visibles. La importación CSV recibe la sucursal elegida en pantalla (el archivo no cambia). |
| **Stock** | Inventario, movimientos, importación y propuesta de salida filtran por la sucursal del producto. |
| **Catálogo público** | El vendedor es la sucursal: `ObtenerProveedorCatalogo` y los listados usan `sucursales.slug`, `nombre`, `ciudad` y `visibilidad_precios`. Una sucursal inactiva o de una cuenta suspendida no aparece. `PrecioPara` toma la visibilidad de la sucursal. |
| **Carrito** | `ListarCarrito` agrupa y ordena por sucursal. |
| **Pedidos** | `Crear` arma **un subpedido por sucursal**; bonos, reglas y "Usar mi saldo" por sucursal (la tienda ya manda el slug del vendedor, que pasa a ser el de la sucursal). Bandeja y detalle del panel filtran por sucursales visibles. El vínculo con "Mis clientes" se crea por sucursal. |
| **Clientes** | "Mis clientes" por sucursal; la ficha muestra en qué sucursales compra. Crear cliente a mano pide la sucursal. |
| **Bonos** | Reglas con `sucursal_id` (el producto o la categoría se validan dentro de esa sucursal). `ReglasEn`, `EscalonesDe`, `Abonar`, `Usar`, `Devolver`, la billetera, el reporte y el vencimiento pasan de proveedor a sucursal. |
| **Registro de proveedor** | Al registrarse, crea la cuenta, su sucursal *Principal* y los cuatro perfiles de partida. |
| **Superadmin** | La ficha de un proveedor lista sus sucursales; suspender la cuenta oculta todas. |

### OpenAPI

Esquemas `Sucursal`, `DatosSucursal`, `Perfil`, `PermisosUsuario`; parámetro `sucursal` en las rutas del panel;
`sucursal_id` en productos y reglas; nota en `ProveedorCatalogo` (D4). `pnpm gen:api` en los dos frontends.

## 4. Panel (`dashboard/`)

- **Selector de sucursal** en la barra superior, al estilo del cambio de tienda de Shopify:
  - "Todas las sucursales" + la lista que devuelve `GET /sucursales`. Se recuerda en `localStorage`.
  - Con una sola sucursal visible, no se muestra.
  - Un contexto de React lo expone y los hooks de TanStack Query lo agregan como `?sucursal=` y a su `queryKey`.
- **Configuración → Sucursales** (solo el dueño): lista, crear, editar, activar y desactivar, con estado vacío que
  explica para qué sirven.
- **Configuración → Perfiles**: lista y editor con una tabla de módulos × (*Sin acceso / Ver / Gestionar*).
- **Usuarios**: en la ficha de un miembro del equipo, perfil y sucursales (casillas, con "Todas").
- **Productos, Stock, Pedidos, Clientes y Bonos**:
  - Columna o insignia de sucursal cuando el selector está en "Todas".
  - Al crear (producto, regla, cliente, importación), campo de sucursal precargado con la del selector.
- **Menú lateral**: oculta los módulos sin permiso de *ver*; los botones de crear o editar se ocultan sin
  *gestionar*. Se lee de `/auth/me`, que gana `permisos` y `sucursales`.

## 5. Tienda (`shop/`)

Gracias a D3 y D4 casi no cambia:

- La página de vendedor (`/proveedores/[slug]`) muestra la sucursal. Se mantiene la ruta.
- Carrito, *Mis pedidos* y *Mi billetera* ya agrupan por `proveedor.slug`, que pasa a ser la sucursal: sin cambios
  de código, solo revisión visual con dos sucursales del mismo dueño.
- Textos: "proveedor" sigue siendo correcto para la ferretería (es a quién le compra).

## 6. Orden de trabajo

Cada paso deja el sistema funcionando y se puede subir por separado.

1. ✅ **Migración y sqlc**: `00009_sucursales.sql`, ajustar consultas para que compilen con las columnas nuevas (todo
   en la sucursal principal). Sin cambios visibles.
2. ✅ **Auth**: sesión con permisos y sucursales, `SucursalesVisibles`, `productos:ver`, perfiles y `/auth/me`. Pruebas
   unitarias de `Puede` y `SucursalesVisibles`.
3. ✅ **Sucursales**: API, pantalla de configuración y selector del panel. Mientras la tienda lea los datos de
   vendedor de `proveedores` (hasta el paso 4), la sucursal principal y "Mi distribuidora" se sincronizan en los
   dos sentidos, y el slug de la principal no se puede cambiar.
4. ✅ **Catálogo, productos y stock** por sucursal, en API y panel. La tienda ya toma nombre, ciudad, slug y
   visibilidad de precios de la sucursal; una sucursal desactivada desaparece de la tienda. El puente de
   sincronización entre la principal y "Mi distribuidora" sigue hasta el paso 5, porque carrito y pedidos todavía
   leen el nombre de la cuenta. También se cerró una fuga: un miembro del equipo con `productos:ver` veía productos
   de otras cuentas.
5. ✅ **Carrito, pedidos y clientes** por sucursal. El pedido se divide en un subpedido por sucursal; "Mis clientes",
   la bandeja y la ficha del cliente respetan las sucursales del usuario. Los datos de contacto del cliente en un
   pedido solo los ve quien tiene el módulo Clientes (Ley 1581). La sincronización de la principal con "Mi
   distribuidora" se queda: ahí se editan los datos de la cuenta y de su sucursal principal.
6. ✅ **Bonos** por sucursal (reglas, billetera, reporte, vencimiento). Cada regla es de una sucursal y aplica solo a
   sus productos; lo ganado entra a la billetera de esa sucursal y solo se usa con ella. El equipo con
   `bonos:administrar` crea reglas y ajusta saldos en sus sucursales.
7. ✅ **Perfiles y permisos de usuarios** en el panel; menú y botones según permisos. Pantalla *Perfiles* (tabla de
   módulos con Sin acceso / Ver / Gestionar), permisos y sucursales en la ficha y en el alta de cada miembro del
   equipo. Sin `pedidos:gestionar`, el detalle del pedido no ofrece acciones ni precios editables.
8. ✅ **Docs**: `contabilidad.md` (fase 1 ✅), `bonos.md` (billetera por sucursal), `AGENTS.md` (modelo de datos con
   sucursal), `auth.md` (perfiles) y `scope.md`.

## 7. Verificación

En el entorno aislado (Postgres 55434, API 18081), con una cuenta de **dos sucursales** y otra cuenta aparte:

1. **Migración** sobre una copia de producción: todos los productos, pedidos, clientes y bonos quedan en la
   principal; las URL de la tienda responden igual; los totales de billetera no cambian.
2. **Aislamiento entre sucursales**: un usuario con solo *Sucursal B* recibe `404` al pedir productos, pedidos,
   stock o reglas de *A*, y no los ve en listados ni en búsquedas. Lo mismo entre cuentas (ya existe).
3. **Permisos**: un perfil sin *Stock* recibe `403` en `/stock`; con *Stock (ver)* lee pero no ajusta; un cambio de
   perfil aplica en la siguiente petición. Un perfil no puede incluir `usuarios:administrar`.
4. **Tienda**: un carrito con productos de dos sucursales del mismo dueño crea **dos subpedidos**; cada uno aparece
   solo en la bandeja de su sucursal.
5. **Bonos**: lo ganado en *A* no se puede usar en *B*; las reglas de *A* no aplican a productos de *B*; el reporte
   filtra por sucursal.
6. **Integridad**: insertar a mano un producto con `sucursal_id` de otra cuenta falla por la FK compuesta.
7. Las pruebas E2E de bonos (fases 2 a 5) siguen pasando.
8. `go vet`, pruebas, `tsc`, lint y revisión en navegador (escritorio y 375 px) del selector, Sucursales, Perfiles y
   la tienda.

## Riesgos

- **Migración en producción**: cambia llaves únicas y la llave primaria de `proveedor_clientes`. Se mitiga probándola
  sobre una copia y con el respaldo automático de `make release`.
- **Consultas que olviden el filtro de sucursal**: la mitigación es que todas pasen por `SucursalesVisibles`, más la
  prueba de aislamiento del punto 2 sobre **cada** ruta del panel.
- **Caché de la tienda**: el catálogo se cachea unos minutos; al desactivar una sucursal sus productos pueden verse
  ese tiempo. Aceptable para el piloto.

## Preguntas para el desarrollador

1. ¿De acuerdo con reutilizar `operador_pedidos` como "Equipo" (D6), o prefieres un rol nuevo `equipo` aunque la
   migración del `enum` vaya sin transacción?
2. ¿De acuerdo con mantener el nombre `proveedor` en la API pública para la sucursal (D4)?
3. ¿El usuario de un perfil puede ver la ficha completa de un cliente (datos de contacto) aunque solo tenga *Pedidos*,
   o se le ocultan? Ley 1581: propuesta, solo con *Clientes (ver)*.

## Pendientes conocidos (después de la fase 1)

- **"Mi distribuidora" y la sucursal principal siguen sincronizadas**: editar una actualiza la otra (nombre, ciudad,
  dirección, WhatsApp, email y visibilidad). Las columnas de vendedor en `proveedores` (`slug`, `ciudad`, `whatsapp`,
  `visibilidad_precios`) ya no las lee la tienda; se pueden quitar en una migración posterior, cuando "Mi
  distribuidora" edite solo los datos de la cuenta.
- El panel no protege las rutas por permiso, solo oculta el menú y los botones: quien escriba la URL de un módulo sin
  permiso ve el error de la API (403). Se puede agregar una pantalla de "sin permiso" más adelante.
- Los perfiles se amplían en cada fase del módulo contable (Facturación, Cartera, Caja, Mostrador, Despacho e
  Informes), con una migración que extienda el `CHECK` de `perfiles_permiso` y la lista `auth.Modulos`.

## Despliegue

1. `make release` desde la raíz: la API corre las pruebas, respalda la base del servidor y aplica la migración
   `00009_sucursales.sql` al arrancar (todo lo existente queda en la sucursal principal de cada cuenta). Después se
   publican la tienda y el panel.
2. Comprobar en producción: la tienda responde con las mismas URL, el reporte de bonos muestra el mismo saldo que
   antes del deploy y "Mi distribuidora" sigue editable.
3. Para volver atrás: restaurar con `pg_restore` el respaldo que deja `make release` en
   `/opt/marketplace/respaldos` y desplegar la versión anterior del código. La migración tiene `Down`, pero en el
   servidor goose solo corre dentro del contenedor al arrancar, y el `Down` solo es seguro mientras ninguna cuenta
   tenga una segunda sucursal.

