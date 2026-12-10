# Sistema de diseño

Cómo se ven y se comportan el dashboard y la tienda. Decidido el 10 de diciembre de 2026. Los colores y el logo están en
[marca.md](marca.md).

Se toman **patrones** de dos productos conocidos, no su identidad: los colores, el logo y los textos son de S.T.A.R.

| | Patrón de referencia | Idea central |
|---|---|---|
| **Dashboard** | Admin de Shopify | Herramienta de trabajo: menú oscuro fijo, contenido en un panel claro, estados vacíos que enseñan qué hacer. |
| **Tienda** | Best Buy | Comercio: buscador protagonista, fondo gris con secciones en tarjetas blancas, filtros en píldoras y botón de compra amarillo. |

---

## Dashboard

### Estructura

```
┌───────────┬──────────────────────────────────────────┐
│ Logo  [⇤] │ ╭──────────────────────────────────────╮ │
│ 🔍 Buscar │ │ [ícono] Título           [acciones]  │ │
│  Ctrl K   │ │ ┌──────────────────────────────────┐ │ │
│           │ │ │ Tarjeta blanca                   │ │ │
│ ⌂ Inicio  │ │ └──────────────────────────────────┘ │ │
│ ▣ Pedidos │ │                                      │ │
│ …         │ ╰──────────────────────────────────────╯ │
│           │   panel gris claro, esquinas redondeadas │
│ ⚙ Cuenta  │                                          │
│ [SB] Nom ⏻│                                          │
└───────────┴──────────────────────────────────────────┘
  fondo negro S.T.A.R
```

- **Menú lateral** (`AppLayout.tsx`): negro, íconos de `lucide-react`. Ítem activo: fondo blanco al 12 % e ícono amarillo.
  Se contrae a solo íconos en escritorio y se despliega por encima en celular.
- **Buscador `Ctrl K` / `⌘K`**: filtra las secciones del menú sin importar tildes y entiende sinónimos (`sinonimos` en
  `navegacion.ts`, por ejemplo "inventario" → Stock). `Enter` abre la primera y `Esc` limpia.
- **Panel de contenido**: gris claro (`zinc-100`) con esquinas redondeadas sobre el fondo negro, ancho máximo `5xl`.
- **Encabezado de sección** (`PageHeader`): compacto, con ícono, título y acciones a la derecha.
- **Contenido** dentro de `Tarjeta` (blanca, borde gris, esquinas `xl`).

### Botones

| Variante | Uso |
|---|---|
| `primario` (negro) | La acción principal de la pantalla. Una sola por pantalla. |
| `marca` (amarillo) | Destacar algo propio de S.T.A.R. Con moderación. |
| `secundario` (blanco con borde) | Acciones alternativas, "Cancelar". |
| `texto` | Acciones menores dentro de un texto o una lista. |

### Estados vacíos (`EstadoVacio`)

Toda sección sin datos usa este componente: ilustración (ícono sobre un círculo gris con media luna amarilla), título,
descripción y una acción.

- **Título:** qué va a haber aquí, en positivo ("Aquí llegarán los pedidos de las ferreterías").
- **Descripción:** para qué sirve y cómo se llena. Una o dos frases.
- **Acción:** un botón que **funcione**. Si la función todavía no existe, se usa `proximamente` ("Disponible pronto")
  en lugar de un botón que no hace nada.

### Inicio: guía de primeros pasos

Una lista de pasos con su estado. Solo se marca como hecho lo que se puede comprobar con datos reales (por ejemplo, el
2FA activo). Lo que todavía no existe aparece como "Disponible pronto".

---

## Tienda

### Estructura

```
┌──────────────────────────────────────────────────────────┐
│  Catálogo mayorista para ferreterías…   Crea tu cuenta   │ franja de aviso
├──────────────────────────────────────────────────────────┤
│ (logo) S.T.A.R  [ Buscar productos, marcas…     🔍 ]  👤 🛒│ barra negra
│ (Categorías ▾) (Todo el catálogo) (Mis pedidos)          │ píldoras
├──────────────────────── franja amarilla ─────────────────┤
│ Inicio › Catálogo › Pinturas                              │ migas
│ ╭──────────────────────────────────────────────────────╮ │
│ │ Título de sección                         Ver más   │ │ Seccion
│ │ (píldora) (píldora) (píldora)                        │ │
│ │ [tarjeta] [tarjeta] [tarjeta] [tarjeta]              │ │
│ ╰──────────────────────────────────────────────────────╯ │
│   fondo gris claro                                        │
└──────────────────────────────────────────────────────────┘
```

- **Buscador**: protagonista y siempre visible. Es un formulario `GET` a `/buscar?q=`: funciona aunque no haya cargado
  el JavaScript.
- **Píldoras** (`Pildora`): navegación y filtros. La activa lleva borde negro grueso.
- **Secciones** (`Seccion`): bloques blancos redondeados sobre el fondo gris, con título y "Ver más" opcional.
- **Migas de pan** (`Migas`) en toda página que no sea la portada.
- **Títulos de impacto** (portada, banners) en Oswald en mayúsculas. Títulos de sección en sans-serif negrita.
- **Botón de compra y acción principal: amarillo con texto negro.** Es el único botón amarillo de cada pantalla.

### Tarjeta de producto (cuando haya catálogo)

```
┌──────────────────┐
│ #1           ♡   │  posición en rankings (opcional) y favorito
│    [ imagen ]    │  fondo blanco, imagen centrada (next/image)
│                  │
│ Nombre del       │  2 líneas como máximo, luego "…"
│ producto…        │
│ Proveedor        │  texto gris pequeño
│ $ 9.300          │  precio grande y en negrita, según la visibilidad del proveedor
│ + IVA            │  si el producto lleva IVA
│ [Agregar]        │  amarillo
└──────────────────┘
```

- Sin precio (proveedor con precios ocultos o persona sin sesión): en lugar del precio, "Pide tu cotización" o
  "Ingresa para ver el precio".
- Las tarjetas se ordenan en una fila con desplazamiento horizontal en la portada y en una cuadrícula en el catálogo.

### Ficha de producto (cuando haya catálogo)

Tres columnas en escritorio, una sola en celular:

```
┌─────────────────────────────────────┐ ┌──────────────────┐
│ [mini] │                │ Proveedor │ │ $ 9.300          │
│ [mini] │    imagen      │ Nombre    │ │ + IVA            │
│ [mini] │   principal    │ SKU       │ │ Cantidad [- 12 +]│
│        │                │ Datos     │ │ [Agregar al      │
│        │                │ clave     │ │  carrito]  ♡     │
└─────────────────────────────────────┘ └──────────────────┘
┌─────────────────────────────────────┐
│ Características (tarjetas con ícono)│
└─────────────────────────────────────┘
```

- **Caja de compra** a la derecha, fija al desplazarse en escritorio: precio (o cotización), cantidad y "Agregar al
  carrito" amarillo, ancho completo.
- Mientras carga el precio (componente aparte, dentro de `<Suspense>`), se muestran bloques grises (*skeleton*), nunca
  un precio vacío o en cero.
- **Características** en tarjetas pequeñas con ícono, etiqueta gris y valor en negrita.

### Estados vacíos

Mismo criterio que en el dashboard, con el botón en amarillo. En la tienda la acción siempre lleva a algo útil (el
catálogo, crear la cuenta), nunca a un callejón sin salida.

---

## Textos (UX writing)

- **Tú**, nunca "usted". Cercano y directo.
- **Botones con verbo** y que digan lo que pasa: "Crear mi cuenta", "Ver catálogo", "Agregar al carrito". Nunca
  "Aceptar" o "Enviar" sueltos.
- **Errores**: qué pasó y cómo seguir. "No encontramos productos para “tornillo”. Revisa cómo está escrito…"
- **Estados vacíos**: qué va a haber, por qué está vacío y qué hacer.
- **No prometer lo que no existe**: si algo todavía no funciona, se dice "Disponible pronto".
- Mismas palabras para lo mismo en todas partes: **ferretería** (no "cliente" de cara a la tienda), **proveedor**
  en la tienda y **distribuidora** en el dashboard.
