# Shop

Tienda pública (Next.js 16, App Router). Es la misma superficie que el catálogo: cualquiera navega los productos de
todos los proveedores, y las ferreterías registradas arman el carrito y envían pedidos.

## Estructura

```
src/
├── app/
│   ├── layout.tsx, page.tsx, not-found.tsx
│   ├── (catalogo)/                     Público, indexable por Google
│   │   ├── productos/                  /productos
│   │   │   └── [proveedor]/[producto]/ /productos/<proveedor>/<producto> (ficha, SEO, pautas)
│   │   ├── categorias/[slug]/          /categorias/<slug>
│   │   ├── proveedores/[slug]/         /proveedores/<slug>
│   │   └── buscar/                     /buscar?q=...
│   └── (cuenta)/                       Sesión de la ferretería
│       ├── ingresar/  registro/
│       ├── carrito/   mis-pedidos/
├── components/     Header, Footer y compartidos.
├── features/       catalogo, carrito, auth, pedidos (componentes y lógica de cada módulo).
└── lib/api/        Cliente tipado. schema.d.ts es generado: no se edita.
```

Las carpetas entre paréntesis son *route groups*: organizan el código pero no aparecen en la URL.

## Reglas

- **Toda la lógica vive en la API de Go.** Next no se conecta a la base de datos ni repite reglas de negocio.
  Nada de Server Actions con lógica propia ni de `route.go` (experimental en Next 16).
- **Cache Components está activo.** Lo que es igual para todos (nombre, fotos, descripción, categorías) se cachea
  con `'use cache'` + `cacheLife`. **El precio depende de la sesión** (visibilidad `registrados`), así que se lee
  en un componente aparte, dentro de `<Suspense>`, y nunca se cachea.
- Leer `params`, `searchParams` o `cookies()` se hace dentro de `<Suspense>`, si no, Next marca la ruta como bloqueante.
- El stock nunca llega a la tienda.
- **Cabeceras de seguridad** en `next.config.ts`. La CSP permite scripts inline (lo exige la hidratación de Next sin
  nonces), así que **nunca se usa `dangerouslySetInnerHTML`** con textos de usuarios o proveedores. Cada dominio externo
  nuevo (imágenes, analítica) se agrega a la CSP. Ver `docs/seguridad.md`.
- Los tipos de la API no se escriben a mano: `pnpm gen:api` cuando cambie `api/openapi/openapi.yaml`.

## Correr en local

```bash
cp .env.example .env.local   # una sola vez
pnpm install
pnpm dev                      # http://localhost:3000
```

El navegador habla con la API por `/api/*` (rewrite en `next.config.ts`), así la cookie de sesión es del mismo
origen que la tienda. El servidor de Next llama directo a `API_URL`.

| Script | Qué hace |
|---|---|
| `pnpm dev` | Servidor de desarrollo |
| `pnpm build` | Build de producción |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | Genera los tipos de rutas (`PageProps<"/ruta">`) y corre tsc |
| `pnpm gen:api` | Regenera `src/lib/api/schema.d.ts` desde el OpenAPI de la API |
