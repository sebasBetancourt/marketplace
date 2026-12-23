# Sistema de diseño

Cómo se ven y se comportan el dashboard y la tienda. Decidido el 10 de diciembre de 2026. Los colores y el logo están en
[marca.md](marca.md).

Se toman **patrones** de dos productos conocidos, no su identidad: los colores, el logo y los textos son de S.T.A.R.

| | Patrón de referencia | Idea central |
|---|---|---|
| **Dashboard** | Admin de Shopify | Herramienta de trabajo: menú oscuro fijo, contenido en un panel claro, estados vacíos que enseñan qué hacer. |
| **Tienda** | Marketplace multiproveedor (tipo OnBuy) | Fondo blanco, barra superior negra, buscador redondeado protagonista, franja amarilla de beneficios, filas de productos en carrusel con flechas y ficha con caja de compra y "Vendido por". |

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
  fondo rojo S.T.A.R
```

- **Menú lateral** (`AppLayout.tsx`): negro (`bg-marco`), en Barlow, íconos de `lucide-react`, texto gris claro. Ítem activo: fondo blanco al 10 %, barra roja a la izquierda e ícono rojo. El rojo de marca no va de fondo en el menú: en un área tan grande cansa la vista.
  Se contrae a solo íconos en escritorio y se despliega por encima en celular.
- **Grupos del menú** (`app/grupos.ts`): las secciones se agrupan por lo que hacen, en este orden. *Inicio* va suelto
  arriba.

  | Grupo | Secciones de hoy | Las que vienen |
  |---|---|---|
  | **Ventas** | Pedidos, Despachos, Clientes, Bonos, Vendedores, Mostrador | — |
  | **Inventario** | Productos, Stock, Categorías | — |
  | **Finanzas** | Cartera, Caja (con egresos), Facturación, Compras, Informes | — |
  | **Administración** | Usuarios, Perfiles, Sucursales, Mi distribuidora, Integraciones, Proveedores | Configuración |

  Cada grupo se pliega con su título y el navegador lo recuerda; el grupo de la sección abierta nunca se esconde. Con
  el menú contraído, los grupos se separan con una línea. Una sección nueva lleva su `grupo` en `navegacion.ts`, y un
  módulo de permisos nuevo, su `Grupo` en `auth.Modulos` (Go): el editor de perfiles los agrupa igual. Administración
  no va en perfiles (es solo del dueño).
- **Buscador `Ctrl K` / `⌘K`**: filtra las secciones del menú sin importar tildes y entiende sinónimos (`sinonimos` en
  `navegacion.ts`, por ejemplo "inventario" → Stock) y el nombre del grupo ("finanzas" muestra todo el grupo). Mientras
  se busca, los grupos plegados se abren. `Enter` abre la primera y `Esc` limpia.
- **Panel de contenido**: gris claro (`zinc-100`) con esquinas redondeadas sobre el fondo rojo, ancho máximo `5xl`.
- **Encabezado de sección** (`PageHeader`): compacto, con ícono, título y acciones a la derecha.
- **Contenido** dentro de `Tarjeta` (blanca, borde gris, esquinas `xl`).

### Kit de admin (desde el 23 de diciembre de 2026)

El panel sigue la estructura del kit de admin tipo Polaris del archivo de la comunidad de Figma *Digital Downloads*
(botones, tarjetas, métricas, banners, tablas y paginación), **con la paleta de S.T.A.R** (rojo, negro y blanco) y
nuestros textos. No se copian logos, imágenes ni textos del kit.

- **Fondo** gris claro (`#f1f1f1`); el contenido va en **tarjetas blancas sin borde** con sombra fina (`shadow-tarjeta`).
- **Encabezado de tarjeta** (`EncabezadoTarjeta`): ícono en un cuadrito suave, título y, a la derecha, un dato
  ("12 filas", "1 de 3 listos") o acciones (flechas, "Ver vencidos").
- **Métricas** (`Metrica`): ícono y título, la cifra grande en Barlow, un pie corto y, si hay serie por día, una mini
  gráfica de área (`Sparkline`). La primera métrica de un informe va en rojo; las demás en negro. La tarjeta entera
  enlaza al detalle.
- **Medidor de dona** (`Medidor`): una parte sobre un total (por ejemplo, vencido sobre lo que te deben).
- **Banners** (`Alerta`): ícono a la izquierda, mensaje con su enlace de acción y, si es informativo, la X para
  cerrarlo. Tipos: `info`, `exito`, `aviso` y `error`.
- **Filtros desplegables** (`BarraFiltros`, `Desplegable`, `FiltroOpcion`, `FiltroFechas`, `Ordenar`): buscador a lo
  ancho, botones de filtro con panel y los aplicados como etiquetas con X. Detalle en
  [`handoff-listas.md`](handoff-listas.md).
- **Paginación** (`Paginacion`): "Mostrando 1 a 50 de 120" a la izquierda y páginas numeradas con flechas a la derecha.
- Inicio: banner de pedidos por atender, métricas (pedidos, ventas del mes, por cobrar), cartera vencida en dona y por
  edades, y los primeros pasos.

### Botones

Relieve del kit: luz arriba y sombra abajo; al presionar quedan hundidos. Tres tamaños (`slim`, `mediano`, `grande`).
Los enlaces que se ven como botón usan `claseBoton(variante, tamano)`; nunca clases sueltas.

| Variante | Uso |
|---|---|
| `primario` (negro) | La acción principal de la pantalla. Una sola por pantalla. |
| `secundario` (blanco con relieve) | Acciones alternativas, "Cancelar". |
| `marca` (rojo) | Destacar algo propio de S.T.A.R. Con moderación. |
| `peligro` (rojo oscuro) | Anular, rechazar o desactivar, siempre después de confirmar. |
| `texto` | Acciones menores dentro de un texto, una tarjeta o una lista. |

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

Patrón de marketplace multiproveedor. Se toma la estructura y la experiencia; la marca, los colores y los
textos son de S.T.A.R (nunca logos, imágenes ni textos de otro sitio).

### Estructura

```
┌───────────────────────────────────────────────────────────────┐
│ Atajos       Mensaje del momento ›         Vende · Panel      │  barra roja (marco)
├───────────────────────────────────────────────────────────────┤
│ [logo] S.T.A.R  ☰ Comprar  ( 🔍 Busca entre…  )  👤  🛒 Carrito │  barra blanca
├───────────────────────────────────────────────────────────────┤
│ ▣ UN SOLO PEDIDO  ▣ PRECIO DE MAYORISTA  ▣ SIGUE…  ▣ REGIÓN    │  franja amarilla (degradado)
└───────────────────────────────────────────────────────────────┘
```

- **"Comprar"** abre el menú de categorías con sus subcategorías (`MenuCategorias`).
- **Buscador**: redondeado, borde negro de 2 px, lupa a la izquierda. En celular baja a su propia fila.
- **Beneficios** (`FranjaBeneficios`): solo promesas que el sistema cumple hoy. Se repiten en la banda negra de
  la portada.
- Fondo de página **blanco**; las secciones sueltas (`Seccion`) llevan borde gris en vez de sombra.

### Portada

Banner rojo con franjas negras y botón blanco "Ver catálogo" → título centrado → tres tarjetas oscuras de
"cómo funciona" (Busca, Compara, Pide) con ícono en círculo blanco → franja amarilla de registro (o de "Mis
pedidos" con sesión) → filas de productos → banda negra "Comprar en S.T.A.R tiene ventajas" → marcas
populares → más filas por categoría.

- **Filas de productos**: título "Lo más nuevo en … - Ver todo" con línea gris debajo (`TituloFila`) y
  `Carrusel` con flechas redondas a los lados (solo aparecen si hay hacia dónde moverse; en celular se desliza).

### Tarjeta de producto

```
┌──────────────────┐
│    [ imagen ]    │  foto grande sobre blanco, sin borde; sombra suave que crece al pasar el mouse
│ Nombre del       │  2 líneas, texto normal (no negrita)
│ producto…        │
│ $ 9.300          │  precio grande y en negrita, según la visibilidad del proveedor
│ + IVA 19 %       │
│ MARCA · PROVEEDOR│  gris, mayúsculas pequeñas
│ [Agregar]        │  negro
└──────────────────┘
```

Sin precio: "Ingresa para ver el precio" o "Precio a convenir". Nunca estrellas ni reseñas (no existen).

Con bono vigente: insignia negra con texto blanco en la esquina de la foto, "🎁 10 % en bono · desde 12 und."
(el escalón de mayor porcentaje). La única promoción que se muestra en la tarjeta es el bono.

### Ficha de producto

```
┌──────┬────────────────┬──────────────────────┬─────────────────────┐
│[mini]│                │ Nombre               │ $ 9.300 + IVA       │
│[mini]│  foto grande   │ Marca | SKU | unidad │ Cantidad [- 1 +]    │
│[mini]│                │ ✓ DISPONIBLE         │ [Agregar al carrito]│
│      │                │ Por qué pedir aquí:  │ El proveedor confirma│
│      │                │ ✓ … ✓ … ✓ …          ├─────────────────────┤
│      │                │ Ver descripción…     │ Vendido por X  ›    │  recuadro gris claro
└──────┴────────────────┴──────────────────────┴─────────────────────┘
También te puede interesar - Ver todo   (carrusel de la misma categoría)
Descripción y detalles                  (texto + tabla de datos)
```

- **Caja de compra** fija al desplazarse en escritorio. Mientras carga el precio, bloques grises; nunca un
  precio vacío o en cero.
- "Disponible para pedir" **no** habla de existencias: el stock nunca se muestra en la tienda.
- Con bono vigente, debajo de la caja de compra va el recuadro "Gana bono por cantidad" (borde negro) con la
  escalera "Desde N unidades · X % en bono (vence en …)" y un enlace a *Mi billetera*.
- La portada tiene la fila "Productos con bono para tu próxima compra" después de "Lo más nuevo".

### Estados vacíos

Mismo criterio que en el dashboard, con el botón en negro. En la tienda la acción siempre lleva a algo útil (el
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
