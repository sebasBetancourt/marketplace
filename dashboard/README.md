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
