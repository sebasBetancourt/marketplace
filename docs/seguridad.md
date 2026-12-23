# Seguridad de la API

Qué protege a la API y por qué. Complementa a [auth.md](auth.md). Última actualización: 9 de diciembre de 2026.

## Límites de peticiones

Hay cuatro capas, de la más amplia a la más específica:

| Capa | Límite | Dónde vive | Qué frena |
|---|---|---|---|
| **Global** | 300 peticiones/min por IP | Memoria (`platform/limite`) | Scripts que barren la API |
| **Endpoints sensibles** | 10/min por IP, compartido entre `login`, `2fa`, `registro` y `password` | Memoria | Fuerza bruta repartida entre muchas cuentas |
| **Por cuenta** | 5 fallos en 15 min (login, 2FA, contraseña actual) | Postgres (`intentos_login`) | Fuerza bruta contra una cuenta |
| **Registro** | 5 ferreterías por IP por hora | Postgres (`auditoria`) | Creación masiva de cuentas falsas |

- Al pasarse, la API responde `429` con `Retry-After` y el formato de error de siempre.
- `/health` y `/health/ready` no tienen límite: los consulta la plataforma de deploy.
- Los límites en memoria se reinician si la API se reinicia y **no se comparten entre instancias**. Si algún día hay
  más de una instancia, se pasan a Redis con `httprate-redis`, sin cambiar los handlers.
- Las IPv6 se agrupan por bloque `/64`, así un atacante no puede rotar direcciones de su propio bloque.

## De dónde sale la IP del cliente

Todos los límites y la auditoría dependen de la IP. La cabecera `X-Forwarded-For` **la puede escribir cualquiera**,
así que la API solo confía en los saltos de proxy configurados en `TRUSTED_PROXIES` y lee la lista **desde la derecha**:

| Despliegue | `TRUSTED_PROXIES` |
|---|---|
| Local, o la API expuesta directo a internet | `0` (se ignora la cabecera) |
| Railway, Render o un Nginx propio | `1` |
| Cloudflare delante de Railway | `2` |

**El dashboard y la tienda llegan a la API por un rewrite** (`/api/*`), que agrega su propio salto. Probado con
Next.js: el rewrite **pasa a la API la cabecera `X-Forwarded-For` tal como la recibe**. En producción (Vercel →
Railway) se espera `X-Forwarded-For: <ip ferretería>, <ip de Vercel>`, es decir `TRUSTED_PROXIES=2`. **Hay que
verificarlo al desplegar**: ingresa desde un celular con datos móviles y revisa en la tabla `auditoria` que la IP del
`login` sea la del celular y no la de Vercel.

**Un valor mayor que el real permite falsear la IP y saltarse todos los límites.** Ante la duda, usa un valor menor:
en el peor caso, todos los clientes parecen venir de la IP del proxy y se limitan juntos, lo que se nota enseguida.

## Inyección SQL

- **Todas las consultas están en `db/queries/*.sql` y pasan por sqlc.** Los valores viajan como parámetros de
  Postgres (`$1`, `$2`...), nunca pegados al texto del SQL. No hay SQL armado con strings en ningún lado.
- **Regla:** nunca concatenar ni usar `fmt.Sprintf` para armar SQL. Si una consulta necesita filtros opcionales, se
  usan `sqlc.narg()` con `IS NULL OR ...`, como en `ListarUsuarios`.
- En búsquedas con `LIKE`/`ILIKE`, el texto se pasa por `validacion.EscaparLike`. No es una inyección, pero sin eso un
  `%` o un `_` funcionaría como comodín.
- Los ids de la URL se convierten a entero antes de usarlos (`/usuarios/1 OR 1=1` responde `400`).

## Entradas del usuario

| Protección | Dónde |
|---|---|
| Solo JSON (`Content-Type: application/json`) | `httpx.DecodeJSON` |
| Cuerpo máximo de 1 MiB | `httpx.DecodeJSON` |
| Campos desconocidos rechazados (no se puede colar `"rol": "superadmin"`) | `httpx.DecodeJSON` |
| Un solo objeto JSON por petición | `httpx.DecodeJSON` |
| Textos libres: UTF-8 válido, sin caracteres de control ni byte nulo, largo máximo | `validacion.Texto` |
| Teléfonos validados contra el plan de numeración del país | `platform/telefono` |
| Cabeceras de hasta 64 KiB | `http.Server.MaxHeaderBytes` |

Todo campo de texto nuevo debe pasar por `validacion.Texto` con su largo máximo.

## Cabeceras de seguridad

Todas las respuestas llevan:

| Cabecera | Para qué |
|---|---|
| `X-Content-Type-Options: nosniff` | El navegador no interpreta un JSON como HTML o script |
| `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` | Nada se carga ni se ejecuta desde una respuesta de la API |
| `X-Frame-Options: DENY` | Nadie mete la API en un iframe |
| `Referrer-Policy: no-referrer` | No se filtran URLs a terceros |
| `Cross-Origin-Resource-Policy: same-origin` | Otros sitios no incrustan respuestas de la API |
| `Cache-Control: no-store` | Los datos personales no quedan en cachés intermedios |
| `Strict-Transport-Security` (solo en producción) | Solo HTTPS durante 2 años |

## Otras protecciones

- **XSS:** la sesión va en una cookie `HttpOnly` que JavaScript no puede leer. React y Next.js escapan el contenido
  por defecto: **no usar `dangerouslySetInnerHTML`** con datos que vengan de usuarios.
- **CSRF:** cookie `SameSite=Lax` y cuerpos solo en JSON. Un formulario de otro sitio no puede mandar JSON sin pasar
  por CORS, y la API no responde cabeceras CORS.
- **Timeouts:** 5 s para leer cabeceras (contra *slowloris*), 15 s para leer el cuerpo, 30 s para escribir y 20 s
  como máximo por petición.
- **Errores:** un error interno responde `error_interno` sin detalles. El detalle queda solo en el log.
- **Rutas inexistentes y métodos equivocados** responden JSON (`404`, `405`), sin páginas por defecto.
- **Credenciales de terceros** (Factus): el secreto y la contraseña se guardan cifrados con `AUTH_ENCRYPTION_KEY`
  (AES-GCM, con la cuenta y el campo como contexto), nunca vuelven al navegador y no salen en registros ni auditoría.
  Solo la API llama a Factus; el navegador no, así que la CSP no cambia.
- **Exportación de informes** (CSV): solo con `informes:exportar` y el módulo de los datos, 20 descargas por minuto por
  IP, sin caché y con auditoría (sin los datos). Las celdas de texto que empiezan por `=`, `+`, `-`, `@`, tabulador o
  retorno llevan un apóstrofo delante, para que Excel no las ejecute como fórmulas (inyección de fórmulas).
- **Archivos privados** (soportes de egresos, facturas de proveedores, PDF y XML de documentos electrónicos y **fotos de entrega**, que pueden mostrar la firma y la cédula de quien recibe): en `SOPORTES_DIR`, fuera de la carpeta pública,
  con nombre opaco, permisos 0600 y sin caché. Se sirven solo con sesión y permiso, y los PDF y XML como descarga.
  La foto de entrega la ve el panel con `pedidos:ver` (de sus sucursales) y la ferretería solo la confirmada de su
  pedido. Solo se aceptan JPEG, PNG o WebP (por el contenido, no por la extensión).
- **Reporte de entrega por el enlace de la guía** (sin sesión): el token vigente, una reportada pendiente por pedido
  y 5 envíos por IP cada 10 minutos. No cambia el estado del pedido: la oficina la confirma.

## Cabeceras del dashboard y la tienda

| | Dashboard (Vite) | Tienda (Next.js) |
|---|---|---|
| Dónde se definen | [`dashboard/vercel.json`](../dashboard/vercel.json) (las aplica el hosting) | [`shop/next.config.ts`](../shop/next.config.ts) |
| Cómo se prueban en local | `pnpm build && pnpm preview` (lee las mismas de `vercel.json`) | `pnpm build && pnpm start` |
| `script-src` | `'self'` (estricta: el build no tiene scripts inline) | `'self' 'unsafe-inline'` (ver abajo) |
| `style-src` | `'self'` | `'self'` (en desarrollo, también `'unsafe-inline'`) |
| `connect-src` | `'self'`: solo habla con `/api` | `'self'`: solo habla con `/api` |
| Indexación | `X-Robots-Tag: noindex` (el dashboard no debe salir en Google) | Indexable (la tienda vive del SEO) |
| Integridad de scripts | — | SRI: cada script externo lleva su hash `sha256` |

Las dos además llevan `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`
(sin cámara, micrófono ni pagos; la ubicación solo en la tienda y solo para el propio sitio, `geolocation=(self)`, para
"Usar mi ubicación actual" en *Mi ferretería*), `Cross-Origin-Opener-Policy` y HSTS (solo en producción). La tienda no
envía `X-Powered-By`.

Probado en el navegador: en las dos se bloquean `eval`, los scripts de otros dominios y **el envío de datos a otros
dominios**. En el dashboard también se bloquea un script inline inyectado.

### Vista previa de PDF en el panel (`frame-src 'self' blob:`)

La factura se ve dentro del panel sin descargarla. La API sigue sin dejarse meter en un iframe (`X-Frame-Options:
DENY`): el panel pide el PDF con la sesión, lo guarda en la memoria del navegador (`blob:`) y lo muestra desde ahí.
Por eso la CSP del panel (en `vercel.json` y en `deploy/nginx-star.conf`) permite `frame-src 'self' blob:`. Un
`blob:` solo lo puede crear la propia página, así que no abre la puerta a contenido de otros dominios.

### Por qué la tienda permite scripts inline

Next.js mete **inline** los datos de hidratación de React (`self.__next_f.push(...)`). Con `script-src 'self'` el
navegador los bloquea y la tienda deja de ser interactiva (probado). Hay dos salidas:

- **Nonces**: más estrictos, pero obligan a **renderizar cada página en cada visita** y apagan el prerenderizado
  parcial, que es lo que hace rápidas y buenas para Google las fichas de producto que reciben tráfico de pautas.
- **`'unsafe-inline'` en scripts** (elegido): conserva el prerenderizado.

El riesgo queda acotado porque:

- React y Next **escapan todo** lo que muestran. **Regla: nunca `dangerouslySetInnerHTML` con datos de usuarios o
  proveedores** (nombres y descripciones de productos los escriben terceros).
- Aunque se colara un script, **no puede leer la sesión** (cookie `HttpOnly`) ni **mandar datos a otro dominio**
  (`connect-src`, `img-src` y `form-action` solo permiten el propio sitio).
- Los scripts externos solo pueden venir del propio sitio y con hash SRI.

Si algún día la tienda maneja pagos dentro de sus páginas, conviene migrar las páginas de checkout a nonces.

### Al agregar servicios externos

Cada dominio nuevo hay que agregarlo a la CSP, en los dos lugares si aplica:

- Imágenes en Cloudinary o S3 → `img-src`.
- Analítica o píxel de Meta → `script-src` y `connect-src` (y en la tienda, con `next/script`).
- Antes de desplegar el dashboard, cambia `https://api.TU-DOMINIO.co` en el rewrite de `vercel.json` por el dominio
  real de la API.

## Pendientes

- **Purga de `intentos_login`** (trabajo periódico con River).
- **Escaneo de dependencias:** correr `govulncheck ./...` antes de cada deploy (ya está instalado).
