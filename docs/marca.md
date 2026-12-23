# Identidad S.T.A.R

Colores y logo de la tienda y el dashboard. Tomados de los catálogos de S.T.A.R (diciembre de 2026).

## Colores

Desde el 22 de diciembre de 2026 la marca es **rojo, negro y blanco** (antes, negro y amarillo `#F9BD03`; ese mismo
día se probó carmesí con azul marino). El estilo se tomó como referencia del sitio de un fabricante de herramientas
eléctricas: rojo intenso de fondo, acción en negro y títulos en Barlow. **No se copió** su logo, sus imágenes ni sus
textos. Se eligió entre varias opciones probadas sobre el panel y la tienda reales.

| Token | Panel | Tienda | Uso |
|---|---|---|---|
| `marco` | `#1A1A1A` | `#D81706` | Fondos de marca. Panel: menú y login en **negro** (el rojo en un área tan grande cansa la vista), con el ítem activo marcado en rojo. Tienda: barra superior, banner, pie y franjas en rojo. |
| `tinta` | `#1A1A1A` | `#1A1A1A` | Negro: botón principal y chips seleccionados del panel, texto fuerte, bordes activos y foco de los campos. |
| `tinta-hover` | `#000000` | `#000000` | Hover de lo que va en `tinta`. |
| `marca` | `#D81706` | `#1A1A1A` | Panel: acento sobre blanco (anillo de foco, franjas, insignias). Tienda: botón de compra, chips y avisos. |
| `marca-hover` | `#B01205` | `#000000` | Hover de `marca`. |
| `marca-contraste` | `#FFFFFF` | `#FFFFFF` | Texto **sobre** `marca` o `marco`. |
| `marca-texto` | `#1A1A1A` | `#D81706` | Panel: enlaces y bordes de foco. Tienda: enlaces y acentos ("Ver todo"). |

Los tokens están en `dashboard/src/index.css` y `shop/src/app/globals.css`. **Nunca se usan colores sueltos** en los
componentes. El ámbar queda solo para **avisos** (`Alerta` de aviso, insignias de estado), no es marca.

### Reglas de contraste (WCAG AA)

| Combinación | Contraste | ¿Se puede? |
|---|---|---|
| Blanco sobre rojo | 5,2:1 | ✅ Menú, encabezado, banner, pie |
| Blanco sobre negro | 17:1 | ✅ Botones, chips |
| Negro sobre blanco | 17:1 | ✅ Texto |
| Rojo sobre blanco | 5,2:1 | ✅ Enlaces y acentos de la tienda |
| **Blanco al 80 % o 90 % sobre rojo** | **3,7 a 4,4:1** | ❌ **No alcanza.** Sobre el rojo, el texto va en blanco al 100 %; los enlaces se distinguen con subrayado. |
| **Negro sobre rojo** | **4,0:1** | ❌ Solo para títulos grandes; mejor blanco. |

En el **panel** el menú va en **negro** con texto claro y el ítem activo con una barra y el ícono en **rojo**; la acción
principal va en negro (`Boton` primario, `bg-tinta`). En la **tienda**, la barra superior, el banner y el pie van en rojo y el botón de compra en negro. Ver
[diseno.md](diseno.md).

## Tipografía

- **Barlow** (licencia SIL OFL) en títulos (`h1`, `h2`, `font-titulo`), en el menú del panel y en los botones.
  - Tienda: con `next/font/google`, que la descarga en el build y la sirve desde el propio dominio (la CSP no cambia).
  - Panel: los archivos están en `dashboard/public/fuentes/barlow/` con su licencia (`OFL.txt`), y la CSP
    (`font-src 'self'`) no cambia.
- **Texto corrido**: Geist en la tienda e Inter (o la del sistema) en el panel, que prioriza la lectura.

## Logo

- Archivos: `dashboard/public/logo-star.png`, `shop/public/logo-star.png` (256 px, círculo con fondo transparente),
  favicons e íconos para celular en cada app, y una copia de 512 px en `docs/marca/logo-star-512.png`.
- Es un círculo blanco: **sobre fondos claros lleva un borde fino** (`ring-1 ring-zinc-200`) para que no se pierda.
- Componente `Logo` en cada app (`src/components/Logo.tsx`).

### ⚠️ El logo actual es provisional

Se extrajo de la imagen del catálogo (una foto JPEG de unos 210 px). Además, **el emblema del centro cambia** entre las
portadas de los catálogos, así que no hay una versión única. Hace falta el **archivo original** (SVG, o PNG de al
menos 1024 px con fondo transparente) para reemplazar `logo-star.png` en ambas apps y regenerar los íconos.
