# Auth

Cómo funciona el acceso. Decidido el 9 de diciembre de 2026.

La idea es una **tarjeta de hotel**: abre ciertas habitaciones (rol + distribuidora), sirve por un tiempo, la
recepción la puede anular en cualquier momento y se recodifica al completar el segundo factor.

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Tipo de sesión | **Token opaco en la base de datos**, no JWT | Un JWT no se puede anular antes de que venza. Aquí la revocación es inmediata. |
| Dónde viaja | Cookie `sesion`: `HttpOnly`, `Secure` (en producción), `SameSite=Lax` | JavaScript no la lee (un XSS no la roba) y no viaja en POST desde otros sitios (CSRF). |
| Qué se guarda | Solo el **SHA-256** del token | Si se filtra la base de datos, no hay tarjetas utilizables. |
| Contraseñas | **Argon2id** (19 MiB, 2 iteraciones), mínimo 10 caracteres | Recomendación de OWASP. Los parámetros van dentro del hash. |
| Login | Email **o** celular + contraseña, siempre | El celular se normaliza a E.164 antes de buscar. |
| 2FA | **TOTP** (Google Authenticator, Authy), opcional por usuario | Si el perfil lo tiene activo, el login lo exige. |
| Permisos | **Por rol**, definidos en código ([`permisos.go`](../api/internal/auth/permisos.go)) | Simple. La distribuidora sale siempre de la sesión, nunca de la URL. Ver "Usuarios y roles". |
| OAuth, Google, recuperación de contraseña, accesos temporales, horarios | **No** por ahora | Ver "Fuera de alcance". |

## Tiempos de la tarjeta

| Rol | Canal | Vida máxima | Se cierra tras inactividad |
|---|---|---|---|
| `superadmin` | dashboard | 12 h | 30 min |
| `proveedor` | dashboard | 12 h | 2 h |
| `operador_pedidos` | dashboard | 10 h | 1 h |
| `cliente` | tienda | 30 días | 7 días |
| (pendiente de 2FA) | — | 5 min | — |

Un rol solo entra por su canal: un cliente no entra al dashboard y un superadmin no entra a la tienda.

## Flujo de login

```
POST /auth/login {identificador, password, canal}
  ├─ ¿bloqueado? (5 fallos de la cuenta o 20 de la IP en 15 min) ──► 429 + Retry-After
  ├─ usuario no existe / contraseña mala ──► 401 credenciales_invalidas (misma respuesta y mismo tiempo)
  ├─ cuenta inactiva / canal equivocado ──► 403
  ├─ sin 2FA ──► cookie con tarjeta completa
  └─ con 2FA ──► cookie con pre-tarjeta (5 min, solo sirve para /auth/2fa)
                    └─ POST /auth/2fa {codigo}
                         ├─ código malo o ya usado ──► 401 (cuenta como intento fallido)
                         └─ código bueno ──► se cambia el token (rotación) y queda la tarjeta completa
```

Cada petición pasa por el middleware `Autenticar`: busca el hash del token, revisa que no esté revocada, vencida ni
inactiva, y que el usuario siga activo. Si la tarjeta lleva inactiva más del límite del rol, se anula.

## 2FA

1. `POST /auth/2fa/configurar` genera un secreto y devuelve `otpauth_url` (el dashboard la muestra como QR).
2. `POST /auth/2fa/activar {codigo}` confirma que la app quedó bien y lo enciende. **Cierra las demás sesiones**.
3. `POST /auth/2fa/desactivar {password, codigo}` lo apaga el propio usuario. Una contraseña o un código errados
   cuentan para el bloqueo de la cuenta, igual que en el login.

En el dashboard está en **Seguridad de la cuenta** (`/seguridad`). El QR se genera **en el navegador** con la librería
`qrcode`: el secreto nunca se envía a un servicio externo de QR. La respuesta de `/auth/2fa/configurar` no se guarda en
caché, y el dashboard la borra de memoria apenas se activa o se cancela.

- El secreto se guarda **cifrado con AES-256-GCM** usando `AUTH_ENCRYPTION_KEY`. El cifrado está ligado al id del
  usuario: un secreto copiado a otra fila no descifra.
- Un código **no se puede usar dos veces** (se guarda el último paso aceptado).
- Se tolera un paso de desfase (±30 s) por diferencias de reloj.
- **Si alguien pierde el celular**: un administrador llama a `POST /usuarios/{id}/2fa/desactivar`, que además le
  cierra todas las sesiones.

## Cambio de contraseña

`POST /auth/password {password_actual, password_nueva, codigo?}`

- Pide la **contraseña actual** y, si el usuario tiene 2FA, el **código**. Así, alguien que encuentre una sesión
  abierta en un computador no puede quedarse con la cuenta.
- Una contraseña actual errada **cuenta como intento fallido de login**: 5 fallos bloquean la cuenta 15 minutos,
  tanto para el cambio como para el login.
- La nueva debe tener entre 10 y 128 caracteres y ser distinta a la actual.
- Al cambiarla se **cierran todas las demás sesiones**. La actual sigue abierta.
- Queda en la auditoría como `password_cambiado` o `password_fallido`.

## Sesiones activas

| Endpoint | Qué hace |
|---|---|
| `GET /auth/sesiones` | Mis sesiones: canal, IP, navegador, último uso y cuál es la actual |
| `DELETE /auth/sesiones/{id}` | Cierra una sesión mía (por ejemplo, un computador olvidado) |
| `POST /auth/sesiones/cerrar-otras` | Cierra todas menos la actual |
| `POST /usuarios/{id}/sesiones/revocar` | **Recepción**: un administrador anula todas las tarjetas de alguien de su alcance |

## Usuarios y roles

Los roles son fijos y sus permisos viven en el código. `GET /roles` los lista con sus permisos y dice cuáles puede
asignar quien pregunta. Los usuarios se administran en `/usuarios` con el permiso `usuarios:administrar`.

| Quién | Ve y administra | Puede asignar |
|---|---|---|
| `superadmin` | A todos | Cualquier rol |
| `proveedor` | Solo `proveedor` y `operador_pedidos` **de su distribuidora** | `proveedor` y `operador_pedidos`, siempre en su distribuidora (aunque el body diga otra) |
| Otros | Nadie | Nada |

Reglas:

- Lo que está fuera del alcance responde **404**, no 403, para no revelar que existe.
- **Nadie actúa sobre sí mismo** para desactivarse, cambiarse el rol o resetearse la contraseña (`409 sobre_si_mismo`).
  La propia contraseña se cambia con `POST /auth/password`.
- **Nunca queda la plataforma sin un superadmin activo** (`409 ultimo_superadmin`). Las filas de superadmins se bloquean
  con `FOR UPDATE` durante el cambio, para que dos superadmins no se quiten el rol al mismo tiempo.
- **Cambiar el rol o desactivar cierra todas las sesiones** del usuario. Con otro rol puede tener que entrar por otro canal.
- Los usuarios **no se borran**, se desactivan: la auditoría y los pedidos los referencian.
- La contraseña inicial la pone quien crea la cuenta, y la persona puede seguir usándola.

### Perfiles y sucursales del equipo

Desde la fase 1 de sucursales (`docs/plan-fase1-sucursales.md`), el equipo de una cuenta (rol `operador_pedidos`, que
el panel muestra como **"Equipo"**) puede tener un **perfil** y una lista de **sucursales**:

- **Perfil** (`/perfiles`, solo el dueño): módulos con nivel *ver* o *gestionar* (Pedidos, Catálogo, Stock, Clientes,
  Bonos, Mostrador, Cartera, Caja, Facturación, Compras, Informes, Despachos), agrupados por Ventas, Inventario y
  Finanzas. Gestionar incluye ver (en Informes, "gestionar" es exportar).
  Con perfil, sus permisos **reemplazan** los fijos del rol; sin perfil, conserva los de siempre (gestiona pedidos y
  despachos, consulta stock y bonos; no Cartera, Mostrador, Caja ni Facturación). Toda cuenta nace con cuatro perfiles editables:
  Despachador, Cartera, Cajero y Contador (Cartera con el módulo Cartera completo; Cajero con Cartera y Mostrador
  completos, Caja para ver y Facturación completa; Despachador con Pedidos y Despachos completos y Stock para ver;
  Contador con Mostrador y Caja para ver y Facturación completa). Desde la fase 9, Cajero y Contador tienen además
  Compras e Informes completos.
- **No asignables**: `usuarios:administrar`, `distribuidora:configurar` y `sucursales:administrar`. Son solo del dueño.
- **Sucursales** (`PUT /usuarios/{id}/permisos`): las que puede ver. Vacío = todas, incluidas las que se creen después.
  Lo de otra sucursal responde **404**, igual que lo de otra cuenta.
- Los permisos y las sucursales se leen con la sesión en cada petición: un cambio aplica en la siguiente acción, sin
  cerrar sesión. `/auth/me` devuelve los permisos y sucursales efectivos, y el panel arma el menú con ellos.
- El dueño (`proveedor`) ve todo y no usa perfil. El superadmin y el operador de plataforma (sin cuenta) tampoco.
- **Ley 1581**: en el detalle de un pedido, el teléfono, email y NIT de la ferretería solo los ve quien tiene
  *Clientes (ver)*.
- Cambiar de rol o de cuenta quita el perfil y las sucursales. Cada cambio queda en la auditoría (`perfil_creado`,
  `perfil_editado`, `usuario_permisos`).

### Reset de contraseña

`POST /usuarios/{id}/password {password_temporal}` pone una contraseña temporal, cierra todas las sesiones del usuario y
marca `debe_cambiar_password`. Mientras esa marca esté activa, la persona puede entrar pero **solo** puede usar
`/auth/me`, `/auth/password` y `/auth/logout`. Todo lo demás responde `403 debe_cambiar_password`. Al cambiar la
contraseña, la marca se quita.

### Registro de ferreterías

`POST /auth/registro` crea la ferretería (`clientes`) y su usuario (`cliente`) en **una sola transacción**, activa de
inmediato, y deja la sesión iniciada en la tienda. Exige `acepta_datos: true` (Ley 1581) y guarda la fecha de la
autorización en `clientes.acepta_datos_en`.

### Registro con invitación

Para una ferretería que la distribuidora registró a mano o importó (y que por eso ya existe sin cuenta). El registro
normal **nunca** se liga a una ferretería existente por teléfono o NIT: quien conociera esos datos se quedaría con la
ficha, los pedidos y la billetera de otra.

- La distribuidora genera el enlace en la ficha (`POST /clientes/{id}/invitacion`, permiso `clientes:administrar`,
  solo para ferreterías sin cuenta). Token de 32 bytes al azar; se guarda solo su **hash SHA-256**, como las sesiones,
  por eso el enlace se muestra una sola vez. Vence en **7 días**, sirve **una vez** y generar otro **anula** el anterior
  (`invitaciones_cliente`, una sola vigente por ferretería). El panel arma `{tienda}/registro?invitacion={token}` y lo
  manda por WhatsApp.
- La tienda muestra la ferretería (`GET /auth/invitacion/{token}`) y pide solo los datos de la persona.
  `POST /auth/registro-invitacion` crea el usuario `cliente` ligado a **esa** ferretería, guarda `acepta_datos_en`
  (Ley 1581), marca el enlace como usado y deja la sesión iniciada; todo en una transacción, con la invitación
  bloqueada (`FOR UPDATE`) para que no se use dos veces.
- Un enlace usado, vencido, anulado, inventado o de una ferretería que ya tiene cuenta responde `404
  invitacion_invalida`. Las dos rutas comparten el límite estricto por IP del login y el registro, y el alta cuenta en
  el límite de registros (5 por IP por hora).

### Datos de la ferretería y quién los edita

- **Datos fiscales** (documento, razón social, responsabilidades, municipio, correo de facturación, ubicación): los
  edita la propia ferretería (`/ferreteria/fiscal` y `/ferreteria/ubicacion` en la tienda), cualquier cuenta que la
  tenga como cliente en una sucursal visible con `clientes:administrar` y el superadmin. Se audita el antes y el
  después (`cliente_fiscal_editado`); la ficha muestra la cuenta que hizo el último cambio, no la persona.
- **Condiciones y bloqueo** (por sucursal): solo la cuenta, con `cartera:gestionar` en esa sucursal (desde la fase 3;
  antes `clientes:administrar`). El superadmin las ve pero no las cambia (403).
- **Importar clientes**: solo la cuenta, con `clientes:administrar`, a una de sus sucursales visibles; no crea cuentas.
  Las condiciones de pago del archivo solo se fijan con `cartera:gestionar` (si no, la fila lleva un aviso).

### Cartera

Desde la fase 3 (`docs/plan-fase3-cartera.md`): `cartera:ver` y `cartera:gestionar`.

| Quién | Ve | Gestiona |
|---|---|---|
| Dueño (`proveedor`) | Todo | Todo, más las cuentas bancarias (con `sucursales:administrar`) |
| Equipo con perfil *Cartera* o *Cajero* | Sus sucursales | Registrar y anular pagos, saldo a favor, anular cuentas sin abonos, condiciones y bloqueo, registrar en cartera pedidos viejos, importar la cartera inicial |
| Superadmin | Todas las cuentas | Nada (403) |
| Ferretería (tienda) | Su estado de cuenta con cada sucursal, con su cupo (`/ferreteria/estado-cuenta`) | — |

- **Intereses de mora** (fase 10): los ve `cartera:ver` y los aprueba o descarta `cartera:gestionar`, igual que el
  interés propio de un cliente. La tasa de la sucursal (y si la foto de entrega es obligatoria) la fija el dueño con
  `sucursales:administrar`. La **tasa de usura** solo la registra el superadmin (`POST /mora/usura`).
- **Prueba de entrega** (fase 10): subir la foto y confirmar o rechazar la reportada, `pedidos:gestionar`; ver la
  foto, `pedidos:ver`. El transportista reporta sin sesión con el token de la guía.
- Quien confirma pedidos (`pedidos:gestionar`) elige contado o crédito; el **cupo** en el detalle del pedido solo lo ve
  quien tiene `cartera:ver`.
- Las cuentas bancarias se ven con `cartera:ver`, `caja:ver`, `mostrador:vender` o `pedidos:gestionar` (para elegir la
  cuenta de una transferencia), pero el número completo solo con `sucursales:administrar` (los demás
  ven `****1234`).

### Despachos

Desde la fase 4 (`docs/plan-fase4-despacho.md`): `despachos:ver` y `despachos:gestionar`.

| Quién | Ve | Gestiona |
|---|---|---|
| Dueño (`proveedor`) | Todo | Todo |
| Equipo con perfil *Despachador* (o sin perfil) | Despachos y guías de sus sucursales | Generar, anular y compartir guías |
| Equipo con `pedidos:gestionar` | Las guías desde el pedido (`pedidos:ver`) | Generar, anular y compartir guías desde el pedido |
| Superadmin | Todas las cuentas | Nada (403) |
| Ferretería (tienda) | La guía vigente de sus pedidos, con precios (`/ferreteria/guias/{id}`) | — |
| Sin sesión | La guía del enlace externo (`/guias/publica/{token}`), sin documento ni precios por línea | — |

- Con solo `despachos:ver`, un repartidor ve la lista de despachos y las guías, pero no la bandeja de pedidos.
- Sin `clientes:ver`, la guía sale **sin el documento** del cliente; el teléfono sí, porque hace falta para entregar.
- El enlace externo es un token de 32 bytes (se guarda solo su hash), uno vigente por guía, con límite de 30 peticiones
  por minuto por IP. Deja de servir a los 7 días, al entregar el pedido, al anular la guía o al generar otro.

### Mostrador y caja

Desde la fase 5 (`docs/plan-fase5-mostrador-caja.md`): `mostrador:ver`, `mostrador:vender`, `caja:ver` y
`caja:gestionar`.

| Quién | Ve | Hace |
|---|---|---|
| Dueño (`proveedor`) | Todo | Todo |
| Equipo con `mostrador:vender` (perfil *Cajero*) | Sus ventas y el turno abierto (sin los saldos de los bancos) | Vender, anular (hasta 2 días), devolver, abrir y cerrar la caja, registrar egresos |
| Equipo con `caja:ver` | Movimientos, turnos, egresos, soportes y saldos de las cuentas | — |
| Equipo con `caja:gestionar` | Lo mismo | Otros ingresos, consignar o retirar, categorías, saldos iniciales, anular egresos e ingresos, abrir y cerrar la caja, registrar egresos |
| Superadmin | Nada (403): la caja es de cada cuenta | — |

- Quien entrega un pedido de contado (`pedidos:gestionar`) registra su cobro, que entra a la caja.
- El **soporte** de un egreso solo sale por `GET /caja/egresos/{id}/soporte`, con sesión, `caja:ver` y la sucursal a
  la vista; sin caché, y los PDF se descargan (no se abren dentro del sitio).

### Facturación e Integraciones

Desde las fases 6 y 7 (`docs/plan-fase6-7-facturacion.md`): `facturacion:ver` y `facturacion:gestionar`. Las
**Integraciones** (conexiones de Factus y configuración de facturación por sucursal) usan `distribuidora:configurar`:
son solo del dueño.

| Quién | Ve | Hace |
|---|---|---|
| Dueño (`proveedor`) | Todo | Todo, incluidas las Integraciones |
| Equipo con `facturacion:ver` | Facturas y notas de sus sucursales, PDF y XML | — |
| Equipo con `facturacion:gestionar` (perfiles *Cajero* y *Contador*) | Lo mismo | Emitir facturas (pedidos, mostrador y directas), notas crédito y débito, reintentar y descartar |
| Ferretería (`cliente`) | El PDF de sus facturas **validadas de producción** (`/ferreteria/facturas/{id}/pdf`) | — |
| Superadmin | Nada (403): la facturación es de cada cuenta | — |

- Las credenciales de Factus se guardan **cifradas** con `AUTH_ENCRYPTION_KEY` y nunca vuelven en una respuesta, un
  registro ni la auditoría.
- Pasar una sucursal a **producción** exige `confirmo_produccion` y queda auditado.
- Auditoría: `conexion_factus`, `facturacion_sucursal`, `documento_emitido`, `documento_validado`,
  `documento_rechazado` y `documento_descartado`.
- PDF y XML se guardan en el almacenamiento privado (`SOPORTES_DIR`) y se sirven como descarga, sin caché.

### Compras, informes y vendedores

Desde las fases 8 y 9 (`docs/plan-fase8-9-compras-informes.md`): `compras:ver`, `compras:gestionar`, `informes:ver` e
`informes:exportar`.

| Quién | Ve | Hace |
|---|---|---|
| Dueño (`proveedor`) | Todo | Todo |
| Equipo con `compras:ver` | Compras, terceros y el archivo de la factura del proveedor | — |
| Equipo con `compras:gestionar` (perfiles *Cajero* y *Contador*) | Lo mismo | Registrar y anular compras, terceros, notas de ajuste |
| Equipo con `informes:ver` | Los informes cuyos datos puede ver (ver abajo) | — |
| Equipo con `informes:exportar` (perfiles *Cajero* y *Contador*) | Lo mismo | Descargar en CSV |
| Equipo con `clientes:ver`, `pedidos:ver` o `informes:ver` | Los vendedores | — |
| Equipo con `clientes:administrar` | Lo mismo | Crear y editar vendedores, asignarlos a los clientes |
| Equipo con `pedidos:gestionar` | — | Cambiar el vendedor de un pedido |
| Superadmin | Nada (403): son de cada cuenta | — |

- Cada informe pide, además de `informes:ver`, el módulo de sus datos: ventas comercial (`pedidos:ver` o
  `mostrador:ver`), ventas fiscal, IVA y rechazados (`facturacion:ver`), recaudo, caja y movimientos (`caja:ver`),
  egresos y compras (`caja:ver` o `compras:ver`) y cartera (`cartera:ver`). Sin él, 403.
- Todo se filtra por la cuenta y las sucursales visibles. La exportación tiene un límite de 20 por minuto por IP.
- Reintentar o descartar un documento soporte sigue pidiendo `facturacion:gestionar` (como cualquier documento).
- Auditoría: `tercero_creado`, `tercero_editado`, `compra_registrada`, `compra_anulada`, `vendedor_guardado`,
  `vendedor_asignado` e `informe_exportado` (con el informe y el rango, nunca los datos).

### Registro de proveedores

`POST /auth/registro-proveedor` crea la distribuidora (`proveedores`, con su slug para la URL pública) y su primer
usuario (`proveedor`) en una sola transacción. La distribuidora queda `verificada` y publica sin aprobación previa; el
superadmin la puede suspender. Su visibilidad de precios arranca en `oculto`.

**No inicia sesión**: el proveedor entra por el dashboard, que es otro sitio, y la cookie de la tienda no le sirve
allá. La tienda le muestra "Ir a mi panel". Tiene el mismo límite que el registro de ferreterías (5 por IP por hora,
contados aparte).

En la tienda, `/registro` pregunta primero **"Quiero comprar"** o **"Quiero vender"** (`?tipo=comprar|vender`). Si una
cuenta de proveedor intenta ingresar por la tienda, la API responde `canal_no_permitido` y la tienda le ofrece el
enlace a su panel.

### Errores de validación

Responden `422` con el campo a marcar en el formulario:

```json
{ "error": { "code": "validacion", "message": "Ya existe una cuenta con ese celular", "campo": "telefono" } }
```

## Auditoría

Tabla `auditoria`, **de solo inserción**: un trigger de Postgres rechaza cualquier `UPDATE` o `DELETE`, incluso
desde la aplicación. Se registra `login`, `login_fallido`, `login_bloqueado`, `login_2fa_fallido`, `logout`,
`sesion_revocada`, `sesiones_revocadas`, `2fa_activado`, `2fa_desactivado`, `password_cambiado`, `password_fallido`,
`password_reseteado`, `usuario_creado`, `usuario_editado`, `usuario_rol_cambiado`, `usuario_activado`,
`usuario_desactivado` y `cliente_registrado` (con `invitacion` en los datos si fue con enlace), con usuario,
IP, navegador y datos extra en JSON. Las acciones de negocio (por ejemplo `producto_bloqueado`, o las de clientes: `cliente_fiscal_editado`,
`cliente_condiciones`, `cliente_bloqueado`, `cliente_desbloqueado`, `cliente_invitado` y `clientes_importados`; o las
de cartera: `cuenta_creada` (con `supera_cupo` si pasó el cupo), `cuenta_anulada`, `recibo_creado`, `recibo_anulado`,
`saldo_favor_aplicado`, `saldo_favor_devuelto`, `cuenta_bancaria_guardada` y `cartera_importada`; o las de despacho:
`guia_creada`, `guia_anulada` y `guia_compartida`; o las de caja y mostrador: `turno_abierto`, `turno_cerrado` (con
la diferencia), `egreso_creado`, `egreso_anulado`, `ingreso_creado`, `ingreso_anulado`, `traslado_caja`,
`saldo_inicial_cuenta`, `cobro_pedido`, `venta_mostrador`, `venta_mostrador_anulada` y `devolucion_mostrador`) se
agregan en
[`auditoria.go`](../api/internal/auditoria/auditoria.go).

## Proveedores y productos

- Un proveedor nuevo queda `verificado` por defecto: publica sin aprobación previa.
- El superadmin puede **bloquear cualquier producto** en cualquier momento (`productos.bloqueado_en`, `bloqueado_por`,
  `motivo_bloqueo`). El proveedor no puede quitar el bloqueo.
- Un producto se ve en la tienda solo si está `activo`, no está bloqueado y su proveedor no está `suspendido`.

## Crear el primer superadmin

No hay registro de superadmins por la API. Se crea desde la terminal:

```bash
go run ./cmd/admin crear-superadmin -nombre "Sebastián" -email tu@email.com -telefono 3001234567
```

La contraseña se pide por la terminal, nunca como flag (quedaría en el historial del shell).

## Fuera de alcance (por ahora)

- OAuth / "Ingresar con Google".
- Recuperación de contraseña por email o WhatsApp (el camino actual es el reset por un administrador).
- Permisos por usuario, accesos temporales y restricción por horario.
- Una persona en varias distribuidoras.

## Pendientes conocidos

- **Purga de `intentos_login`**: crece con cada intento. Un trabajo periódico (River, v1) debe borrar lo de más de 30 días.
  La auditoría no se purga.
- **Bloqueo por IP**: depende de que la API esté detrás de un proxy que ponga `X-Forwarded-For`. Expuesta directo, la IP se puede falsear.
