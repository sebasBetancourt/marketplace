# Identidad S.T.A.R

Colores y logo de la tienda y el dashboard. Tomados de los catálogos de S.T.A.R (diciembre de 2026).

## Colores

| Token | Valor | Uso |
|---|---|---|
| `marca` | `#F9BD03` | Amarillo S.T.A.R. Botón de compra y acción principal de la **tienda**, íconos activos del menú, franjas y acentos. |
| `marca-hover` | `#E5AD00` | Hover de los botones amarillos. |
| `marca-contraste` | `#0A0A0A` | Texto **sobre** amarillo. |
| `marca-texto` | `#8A6300` | Enlaces y texto de marca **sobre fondo claro**. |
| `tinta` | `#0A0A0A` | Negro S.T.A.R: menú del dashboard, encabezado y pie de la tienda, login. |

El amarillo se midió en la franja sólida de la portada del catálogo (`#F9BD03`). En otras páginas varía hasta `#FDCF03`
por la compresión JPEG de las imágenes.

Los tokens están en `dashboard/src/index.css` y `shop/src/app/globals.css`. **Nunca se usan colores sueltos** en los
componentes.

### Reglas de contraste (WCAG AA)

| Combinación | Contraste | ¿Se puede? |
|---|---|---|
| Negro sobre amarillo | 11,6:1 | ✅ Botones |
| Amarillo sobre negro | 11,6:1 | ✅ Menú, encabezados |
| Blanco sobre negro | 19,8:1 | ✅ |
| Ámbar oscuro (`marca-texto`) sobre blanco | 5,4:1 | ✅ Enlaces |
| **Amarillo sobre blanco** | **1,7:1** | ❌ **Nunca como texto.** Solo como fondo o franja. |

En el **dashboard** la acción principal va en **negro** y el amarillo queda para acentos (ícono activo del menú,
iniciales del usuario, ilustraciones). En la **tienda** la acción principal y el botón de compra van en **amarillo**.
Ver [diseno.md](diseno.md).

## Tipografía

- **Tienda:** títulos en **Oswald** (mayúsculas condensadas, como en el catálogo) y texto en Geist. Next descarga
  las fuentes en el build y las sirve desde el propio dominio, así que no hace falta abrir la CSP a Google Fonts.
- **Dashboard:** Inter o la fuente del sistema. Es una herramienta de trabajo y prioriza la lectura.

## Logo

- Archivos: `dashboard/public/logo-star.png`, `shop/public/logo-star.png` (256 px, círculo con fondo transparente),
  favicons e íconos para celular en cada app, y una copia de 512 px en `docs/marca/logo-star-512.png`.
- Es un círculo blanco: **sobre fondos claros lleva un borde fino** (`ring-1 ring-zinc-200`) para que no se pierda.
- Componente `Logo` en cada app (`src/components/Logo.tsx`).

### ⚠️ El logo actual es provisional

Se extrajo de la imagen del catálogo (una foto JPEG de unos 210 px). Además, **el emblema del centro cambia** entre las
portadas de los catálogos, así que no hay una versión única. Hace falta el **archivo original** (SVG, o PNG de al
menos 1024 px con fondo transparente) para reemplazar `logo-star.png` en ambas apps y regenerar los íconos.
