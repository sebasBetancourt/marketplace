# Especificación de entrega — Listas del panel: filtros desplegables, paginación, Pedidos y Productos

Del 23 de diciembre de 2026. Sigue el kit de admin descrito en [`diseno.md`](diseno.md) (sección *Kit de admin*),
con la paleta de [`marca.md`](marca.md). Implementado en `dashboard/src`; esta hoja es la referencia para
mantenerlo y para llevar el patrón a las listas que falten.

## Resumen

Las listas del panel son la herramienta de trabajo diaria: hay que encontrar rápido "lo que me toca". Por eso:

- **Pestañas** para el estado (lo que más se usa, a un clic y con contador).
- **Buscador** a lo ancho y, a su derecha, **filtros desplegables** y **Ordenar**.
- Los filtros aplicados se ven como **etiquetas** que se quitan con la X; "Limpiar todo" deja la pestaña.
- **Paginación numerada** al pie.
- En Pedidos, cada fila dice **qué sigue** con un botón (Responder, Confirmar, Entregar).
- Todo vive en la **URL**: el botón atrás y los enlaces compartidos conservan la vista.

## Estructura

```
┌ Tarjeta ───────────────────────────────────────────────────────────────┐
│ Todos 11 · Nuevos ③ · En negociación · Por entregar 1 · …   (pestañas) │
├────────────────────────────────────────────────────────────────────────┤
│ [🔍 Buscar por ferretería o número de pedido      ] [Fecha▾][Pago▾][⇅ Ordenar▾] │
│ (Pago: Crédito ✕) (Fecha: 1 dic – 23 dic ✕)  Limpiar todo               │
├────────────────────────────────────────────────────────────────────────┤
│ tabla (≥ 768 px)  ·  tarjetas (< 768 px)                               │
├────────────────────────────────────────────────────────────────────────┤
│ Mostrando 1 a 50 de 120                         [‹] 1 2 … 5 6 7 … 12 [›] │
└────────────────────────────────────────────────────────────────────────┘
```

## Tokens

| Token | Valor | Uso |
|---|---|---|
| `bg-[#f1f1f1]` (body) | gris claro | Fondo de la página |
| `shadow-tarjeta` | 0 1px 0 rgba(26,26,26,.07) + anillo 1px | Tarjeta de la lista |
| `shadow-boton` | relieve claro | Buscador, botones de filtro, páginas |
| `shadow-boton-tinta` | relieve oscuro | Página actual, botón "Responder" |
| `shadow-popover` | sombra del panel | Panel del desplegable |
| `tinta` #1A1A1A | negro | Pestaña activa, anillo de filtro activo, radios (`accent-tinta`) |
| `marca` #D81706 | rojo | Contador de "Nuevos" (texto blanco al 100 %) |
| `red-50/40` | rosado muy tenue | Fondo de las filas de pedidos nuevos |
| Barlow (`font-titulo`) | 500/700 | Botones |
| Inter | 400–600 | Texto de tabla, 14 px; secundarios 12 px |

Medidas: controles de 32 px de alto (`h-8`), radio de 8 px (`rounded-lg`), panel de 240 px (`w-60`; fechas y
categoría 288 px), separación entre controles de 8 px (`gap-2`), padding de la barra de 12 px (`p-3`).

## Componentes

| Componente | Archivo | Props | Notas |
|---|---|---|---|
| `BarraFiltros` | `components/filtros/BarraFiltros.tsx` | `texto`, `onTexto`, `placeholder`, `filtros`, `activos[]`, `onLimpiar` | Buscador con X para borrar; etiquetas de filtros aplicados |
| `Desplegable` | `components/filtros/Desplegable.tsx` | `etiqueta`, `resumen`, `icono`, `alinear`, `ancho`, `children(cerrar)` | Activo: "Etiqueta: valor" con anillo negro |
| `Opciones` / `Casillas` | `components/filtros/Opciones.tsx` | `titulo`, `opciones[]`, `valor(es)`, `onCambiar` | Una (radio) o varias (casillas); título en versalitas |
| `QuitarFiltro` | idem | `visible`, `onQuitar` | Pie del panel |
| `FiltroOpcion` | `components/filtros/FiltroOpcion.tsx` | `etiqueta`, `titulo`, `opciones`, `valor`, `onCambiar` | Atajo: desplegable de una opción que se cierra al elegir |
| `FiltroFechas` | `components/filtros/FiltroFechas.tsx` | `desde`, `hasta`, `onCambiar` | Atajos (Hoy, 7 días, 30 días, Este mes) + rango |
| `Ordenar` | `components/filtros/Ordenar.tsx` | `opciones`, `valor`, `onCambiar` | La primera opción es la de siempre y no cuenta como filtro |
| `Paginacion` | `components/ui/Paginacion.tsx` | `pagina`, `porPagina`, `total`, `onCambiar` | Se oculta con una sola página; 1 … 4 5 6 … 10 |
| `useFiltrosUrl` | `lib/useFiltrosUrl.ts` | — | `valor`, `poner`, `q`/`texto` (300 ms), `pagina`, `irAPagina`, `limpiar(conservar)` |

## Pantallas

### Pedidos (`/pedidos`)

- **Pestañas**: Todos · Nuevos · En negociación · **Por entregar** (antes "Confirmados") · Entregados · Rechazados ·
  Cancelados, con contador; el de Nuevos en rojo.
- **Banner** "N pedidos nuevos esperan tu respuesta. Ver nuevos" fuera de la pestaña Nuevos.
- **Buscar** por razón social o **número de pedido** (`12` o `#12`).
- **Filtros**: Fecha (día de creación, hora de Colombia), Pago (Contado · Crédito · Sin definir), Ordenar (Más
  recientes · Más antiguos · Mayor valor · Menor valor · Ferretería A–Z).
- **Fila**: `#N` y "hace 3 h" (la fecha exacta en el `title`), ferretería y ciudad, estado + forma de pago, total sin
  IVA con "N productos · M sin precio", y el **siguiente paso**: Responder (negro, en nuevos), Confirmar, Entregar
  (blancos); los cerrados muestran una flecha. Las filas nuevas van en negrita sobre rosado tenue.
- API: `GET /pedidos?forma_pago=&desde=&hasta=&orden=` y `forma_pago` en cada fila.

### Productos (`/productos`)

- **Pestañas**: Todos · **En la tienda** · **Ocultos** · Bloqueados (antes Activos / Inactivos: dicen qué ve la
  ferretería).
- **Filtros**: Categoría (árbol con buscador desde 9 categorías; una principal incluye sus subcategorías), Stock (Con
  existencias · Stock bajo · Agotados; solo con `stock:ver`), Ordenar (Editados recientemente · Nombre · Precio ↑ ·
  Precio ↓ · Menos existencias).
- **Fila**: miniatura de 40 px (la primera foto o un ícono de caja), nombre (una línea) y SKU · marca, estado,
  categoría ("Sin categoría" en gris), precio con "+ IVA 19 %" o "A convenir", stock con insignia **Agotado** o
  "Bajo (mín. N)" en ámbar, flecha.
- API: `GET /productos?stock=&orden=`; la lista trae `imagenes` (una consulta por página).

### Resto de listas

- Paginación numerada en Clientes, Proveedores, Usuarios, Stock, Movimientos de inventario, Movimientos de caja,
  Egresos, Ventas de mostrador, Facturación, Compras, Intereses e Informes.
- Desplegables en lugar de `<select>`: Egresos (Categoría, Deducible), Movimientos de caja (Medio, Origen, Fecha) y
  Movimientos de inventario (Tipo, Fecha).
- **Barra de filtros completa** (buscador, desplegables, etiquetas y "Limpiar todo"):
  - **Clientes**: pestañas por origen; Condición con **casillas** que se combinan (A crédito, Bloqueados, Faltan
    datos para facturar), guardadas en la URL como `condicion=credito,fiscal`; "Último pedido" como "hace 3 días".
  - **Facturación**: pestañas por estado; Tipo, Fecha y Ambiente (Reales (DIAN) · De prueba). API:
    `GET /facturacion/documentos?ambiente=&desde=&hasta=`.
  - **Compras**: Soporte y Fecha (la API ya los aceptaba).

## Estados e interacciones

| Elemento | Estado | Comportamiento |
|---|---|---|
| Botón de filtro | Normal | Blanco con relieve, texto gris oscuro y chevron |
| | Hover | Fondo `zinc-50` |
| | Abierto | Anillo negro de 2 px; chevron girado 180° |
| | Activo | "Etiqueta: valor" en negrita + anillo negro |
| | Foco (teclado) | Contorno rojo de 2 px separado 2 px |
| Panel | Abrir | Clic en el botón |
| | Cerrar | Clic afuera, Escape (el foco vuelve al botón) o elegir una opción de una sola |
| Opción | Hover | Fondo `zinc-50`; toda la fila es clicable |
| Etiqueta activa | X | Quita ese filtro y vuelve a la página 1 |
| Buscador | Escribir | Consulta 300 ms después de la última tecla; X para borrar |
| Tabla | Cargando (primera vez) | 6 filas esqueleto |
| | Recargando (cambio de filtro) | La tabla anterior al 60 % de opacidad hasta que llega la nueva |
| | Sin resultados | "Ningún pedido coincide" + "Ver todos los pedidos" (limpia todo) |
| | Error | Banner rojo sobre la tarjeta con el mensaje de la API |
| Fila | Clic en cualquier parte | Abre el detalle; el número/nombre es un enlace real |
| Paginación | Página actual | Negra con relieve oscuro; flechas desactivadas en los extremos |

## Adaptación a pantallas

| Ancho | Cambios |
|---|---|
| ≥ 1024 px | Buscador y filtros en una fila; tabla completa |
| 768–1023 px | Igual; los filtros pasan a otra línea si no caben |
| < 768 px | Buscador a lo ancho y filtros debajo; la tabla se cambia por **tarjetas** (Pedidos: ferretería, `#N · hace 3 h · ciudad`, total, insignias y el botón del siguiente paso; Productos: miniatura de 48 px, nombre en dos líneas, insignias de estado y stock, precio). Las pestañas se desplazan de lado sin barra visible |

Por qué: en el celular se trabaja con una mano y se mira "qué me toca"; la tarjeta deja el total y la acción a la vista
sin desplazarse de lado.

## Casos borde

- **Sin datos en la cuenta**: estado vacío de la sección (no la tabla vacía).
- **Muchas categorías**: buscador dentro del panel y lista con desplazamiento (máx. 288 px de alto).
- **Nombres largos**: una línea con puntos suspensivos en tabla (dos en celular); ferretería máx. 256 px.
- **Producto sin foto**: ícono de caja sobre gris.
- **Precio sin definir**: "A convenir".
- **Rango de fechas al revés**: los campos limitan `min`/`max`; la API valida el formato (422 `desde`/`hasta`).
- **Valores inválidos en la URL** (`orden=x`): la API responde 422 y la pantalla muestra el error; "Limpiar todo" lo
  arregla.
- **Más de 100 000 filas**: la paginación muestra 1, 2, …, actuales y las dos últimas.

## Movimiento

| Elemento | Disparo | Animación | Duración | Curva |
|---|---|---|---|---|
| Chevron del filtro | Abrir/cerrar | Giro 180° | 150 ms | `ease` (transition por defecto) |
| Botones y opciones | Hover | Cambio de fondo | 150 ms | `ease` |
| Tabla | Recarga | Opacidad 60 % | inmediata | — |

Sin animaciones de entrada del panel: aparece al instante (la lista es de uso intensivo).

## Accesibilidad

- Orden del foco: pestañas → buscador → filtros (izquierda a derecha) → Ordenar → etiquetas → filas → paginación.
- Pestañas: `aria-current="page"` en la activa; el contador es texto (se lee "Nuevos 3").
- Botón de filtro: `aria-expanded` y `aria-controls`; el panel es `role="dialog"` con `aria-label` = etiqueta.
- Opciones dentro de `fieldset`/`legend`; radios con `name` único por panel.
- Etiquetas activas: botón "Quitar Pago: Crédito".
- Paginación: `nav aria-label="Paginación"`, botones "Página 3", "Página anterior/siguiente" y `aria-current`.
- Filas clicables con un enlace real adentro (teclado y lector de pantalla); el botón del siguiente paso es otro enlace.
- Escape cierra el panel y devuelve el foco. Contraste: blanco sobre rojo y negro al 100 %.

## Pendiente

- Varias opciones a la vez en un filtro (por ejemplo, dos categorías): `Casillas` ya existe; falta que la API acepte
  listas.
