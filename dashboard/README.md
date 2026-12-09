# Dashboard

Dashboard operativo (React + Vite) para `superadmin`, `proveedor` y `operador_pedidos`. Los clientes (ferreterías)
no entran aquí: usan la tienda (`shop/`).

## Stack

| Pieza | Herramienta |
|---|---|
| Build y dev server | Vite |
| Rutas | React Router |
| Datos del servidor | TanStack Query + `openapi-fetch` (cliente tipado desde el contrato de la API) |
| Estilos | Tailwind CSS v4, con tokens en `src/index.css` |
| Lint | oxlint |

## Estructura

```
src/
├── app/            Providers, router, layout y menú por rol.
├── components/     Componentes compartidos (sin lógica de negocio).
├── lib/api/        Cliente de la API. schema.d.ts es generado: no se edita.
└── features/       Un módulo por sección, igual que en la API:
    ├── auth/  dashboard/  pedidos/  productos/  stock/
    └── clientes/  categorias/  proveedores/  usuarios/
```

Cada feature tiene sus páginas, sus hooks de datos (`useProductos`, `useCambiarEstadoPedido`...) y sus componentes.
Si un componente lo usan dos features, sube a `components/`.

## Sesión

- **La cookie de sesión es `HttpOnly`**: el dashboard no la puede leer. Para saber si hay sesión pregunta a
  `GET /auth/me` con `useSesion()` (`features/auth/sesion.ts`).
- **`RequiereSesion`** protege todas las rutas del menú: sin sesión manda a `/login` (y después vuelve a donde iba);
  si la API exige cambiar la contraseña, manda a `/cambiar-password` y no deja salir de ahí.
- Dentro de las rutas protegidas, el usuario se lee con **`useUsuario()`** (`features/auth/contexto.ts`), nunca
  directo del caché: así no se ve vacío en el instante en que la sesión se acaba.
- **Si cualquier petición recibe `401`** (la sesión venció, la cerró un administrador o se cambió la contraseña en otro
  dispositivo), `providers.tsx` vacía la sesión, el guard manda al login y ahí se muestra "Tu sesión terminó".
- **Login en dos pasos** si el usuario tiene 2FA: contraseña y luego código de 6 dígitos. La pre-sesión dura 5 minutos.
- **Seguridad de la cuenta** (`/seguridad`): activar y desactivar el 2FA con QR, y enlace al cambio de contraseña.
  El QR se genera en el navegador; **nunca usar un servicio externo para generarlo**, porque recibiría el secreto.
  Al superadmin sin 2FA se le muestra un aviso en el inicio.
- Al cerrar sesión se borra todo el caché de datos, para que quien entre después no vea datos ajenos.
- Los errores de la API llegan como `ErrorApi` (`lib/api/errores.ts`) con `status`, `codigo` y `campo`. Las pantallas
  deciden por `codigo`, no por el texto.

## Reglas

- **El dashboard no decide permisos.** El menú por rol es solo UX. Quien autoriza cada acción es la API.
- **Todo dato del servidor pasa por TanStack Query.** Nada de `useEffect` + `fetch`.
- **Los tipos de la API no se escriben a mano.** Si cambia `api/openapi/openapi.yaml`, corre `pnpm gen:api`.
- Colores y fuentes salen de los tokens de `src/index.css`, no de valores sueltos.

## Correr en local

Con la API corriendo en `:8080` (ver `api/README.md`):

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

Las **cabeceras de seguridad** (CSP estricta incluida) están en `vercel.json`, y `pnpm preview` las aplica para
probar el build en local. En `pnpm dev` no se aplican porque el HMR de Vite necesita scripts inline. Ver
`docs/seguridad.md`.

En desarrollo, Vite manda `/api/*` a `http://localhost:8080/*`. En producción, el dashboard y la API deben vivir en el
mismo sitio (por ejemplo `dashboard.dominio.co` y `api.dominio.co`) para que la cookie de sesión funcione.

| Script | Qué hace |
|---|---|
| `pnpm dev` | Servidor de desarrollo |
| `pnpm build` | Typecheck y build de producción |
| `pnpm preview` | Sirve el build en `:4173` con las cabeceras de seguridad de producción |
| `pnpm lint` | oxlint |
| `pnpm gen:api` | Regenera `src/lib/api/schema.d.ts` desde el OpenAPI de la API (usa TypeScript 5 vía `pnpm dlx`, porque TS 7 no tiene la API de JS que necesita el generador) |
