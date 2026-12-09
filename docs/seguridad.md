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

## Pendientes

- **Purga de `intentos_login`** (trabajo periódico con River).
- **Cabeceras de seguridad en el dashboard y la tienda**, sobre todo la CSP. Se configuran en Vercel o Netlify y
  en `next.config.ts`, no en la API.
- **Escaneo de dependencias:** correr `govulncheck ./...` antes de cada deploy (ya está instalado).
