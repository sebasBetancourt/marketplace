# API

Backend en Go. Toda la lógica de negocio y la autenticación viven aquí. La tienda (Next.js) y el panel
(React + Vite) solo consumen esta API.

## Estructura

```
api/
├── Dockerfile               Imagen de la API (binario + goose).
├── compose.yaml             Postgres + API. `docker compose up -d` o `make up`.
├── cmd/api/                 Punto de entrada: lee la configuración, conecta la base de datos y arranca el servidor.
├── cmd/admin/               Tareas fuera de la API (crear el primer superadmin).
├── db/
│   ├── migrations/          Migraciones de goose. Nunca se edita una ya aplicada; se crea una nueva.
│   └── queries/             SQL de sqlc, un archivo por módulo (productos.sql, pedidos.sql...).
├── internal/
│   ├── config/              Variables de entorno y su validación.
│   ├── server/              Router chi, middlewares globales y montaje de las rutas de cada módulo.
│   ├── db/                  Código generado por sqlc. No se edita a mano.
│   ├── platform/            Piezas técnicas sin reglas de negocio:
│   │   ├── database/        Pool de pgx y helper de transacciones.
│   │   ├── httpx/           Respuestas JSON, errores HTTP y lectura de bodies.
│   │   ├── cifrado/         AES-256-GCM para secretos guardados en la base de datos.
│   │   └── telefono/        Normalización a E.164 (+573001234567).
│   ├── auth/                Login, 2FA, sesiones, permisos por rol y middleware. Ver docs/auth.md.
│   ├── auditoria/           Registro de solo inserción de accesos y acciones.
│   ├── usuarios/            Cuentas y roles.
│   ├── proveedores/         Distribuidoras: administración (superadmin, suspender) y "Mi distribuidora".
│   ├── clientes/            "Mis clientes": ferreterías de cada distribuidora (por pedido o registradas a mano).
│   ├── productos/           Catálogo de cada proveedor (crear, editar, bloquear).
│   ├── categorias/          Categorías globales en dos niveles (las administra el superadmin).
│   ├── catalogo/            Vista pública del catálogo para la tienda (sin stock; precio según la visibilidad).
│   ├── carrito/             Carrito de ferreterías con sesión (el de visitantes vive en el navegador y se fusiona al ingresar).
│   ├── pedidos/             Envío del carrito, "Mis pedidos" y bandeja: subpedidos por distribuidora, estados, precios y eventos.
│   ├── stock/               Movimientos de stock y avisos (solo para el panel).
│   └── notificaciones/      Avisos (email/Telegram en el piloto, WhatsApp con River después).
├── openapi/                 Contrato de la API (openapi.yaml). De aquí salen los tipos TS de los frontends.
├── sqlc.yaml
├── go.mod
└── .env.example
```

## Convenciones

- **Paquetes por módulo de negocio, no por capa.** Cada módulo de `internal/` tiene lo suyo:
  - `handler.go`: HTTP (decodifica, valida la forma, llama al servicio, responde).
  - `service.go`: reglas de negocio y transacciones.
  - `routes.go`: monta sus rutas en el router que le pasa `server`.
- Los módulos usan las consultas generadas en `internal/db`. Las queries de sqlc **siempre filtran por
  `proveedor_id`** cuando el dato pertenece a un proveedor. Así un proveedor nunca ve lo de otro.
- Las dependencias entre módulos van en una sola dirección. Por ejemplo, `pedidos` puede usar `catalogo`, pero no al revés.
- Los structs de respuesta HTTP son propios de cada módulo. **Nunca se serializa directamente un struct de `internal/db`**,
  porque podrían filtrarse el stock o el `password_hash`.
- Los teléfonos se normalizan con `platform/telefono` **antes** de guardar o buscar. La base de datos rechaza
  cualquier número que no esté en E.164.

## Herramientas

| Herramienta | Uso |
|---|---|
| `goose` | Migraciones: `make migrate-up` (usa `go tool goose`, no hace falta instalarlo). |
| `sqlc` | Generar `internal/db` desde `db/queries`: `make sqlc` (usa `go tool sqlc`). |
| `chi` | Router HTTP. |
| `pgx/v5` | Driver de Postgres. |
| `River` | Colas de trabajos (a partir de v1). |

## Correr en local

```bash
cp .env.example .env   # una sola vez; completa AUTH_ENCRYPTION_KEY con: openssl rand -base64 32
make superadmin NOMBRE="Tu nombre" EMAIL=tu@email.com   # una sola vez; pide la contraseña
make dev               # levanta Postgres (puerto 55432), migra y corre la API en :8080 con recarga automática
make up                # API + Postgres en Docker (migraciones al arrancar)
```

## Docker y VPS

```bash
make up                # construye la imagen y levanta db + api
make logs              # sigue los logs de la API
make down              # apaga los contenedores (el volumen de Postgres y las fotos se quedan)
make release           # pruebas, respaldo de la base, sube la imagen al VPS y `docker compose up -d`
```

El servidor se configura una vez en `deploy/release.env` (copia `deploy/release.env.example`). Desde la raíz del
repo, `make release` despliega la API, la tienda y el panel; ver la sección *Deploy* del README principal.

En el servidor hace falta Docker con el plugin Compose v2, y un `.env` en `RELEASE_PATH` (por defecto `/opt/marketplace`) con `AUTH_ENCRYPTION_KEY`, `ENV=production` y `TRUSTED_PROXIES=1` si hay Nginx delante. `make release` no pisa ese `.env` ni el volumen de fotos.

Primera vez en el VPS, crea el `.env` **antes** del release:

```bash
ssh usuario@servidor
sudo mkdir -p /opt/marketplace
# pega el contenido de api/.env.example y completa AUTH_ENCRYPTION_KEY (openssl rand -base64 32)
# ENV=production
# TRUSTED_PROXIES=1
# API_BIND=127.0.0.1:8080
```

| Endpoint | Para qué |
|---|---|
| `GET /health` | ¿El proceso está vivo? No toca la base de datos. Es el que usa la plataforma de deploy para reiniciar. |
| `GET /health/ready` | ¿Puede atender peticiones? Hace ping a Postgres. Responde `503` si la base de datos no responde. |
