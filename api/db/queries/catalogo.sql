-- Catálogo público. Un producto se ve en la tienda solo si está activo, no está
-- bloqueado, su sucursal está activa y su cuenta está verificada (no
-- suspendida). El vendedor que ve la ferretería es la sucursal: los campos
-- proveedor_* traen sus datos. Nunca se devuelve el stock.

-- name: ListarCatalogo :many
SELECT p.id, p.slug, p.sku, p.nombre, p.marca, p.unidad_venta, p.precio, p.iva_pct,
       su.slug AS proveedor_slug, su.nombre AS proveedor_nombre, su.ciudad AS proveedor_ciudad,
       su.visibilidad_precios,
       c.slug AS categoria_slug, c.nombre AS categoria_nombre,
       coalesce((SELECT pi.url FROM producto_imagenes pi WHERE pi.producto_id = p.id ORDER BY pi.orden, pi.id LIMIT 1), '')::text AS imagen_url
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
LEFT JOIN categorias c ON c.id = p.categoria_id AND c.activa
WHERE p.activo AND p.bloqueado_en IS NULL
  AND (sqlc.narg('categoria_ids')::bigint[] IS NULL OR p.categoria_id = ANY(sqlc.narg('categoria_ids')::bigint[]))
  AND (sqlc.narg('proveedor_slug')::text IS NULL OR su.slug = sqlc.narg('proveedor_slug'))
  -- Búsqueda: cada palabra aparece en el nombre, la marca o el SKU ("martillo bola"
  -- encuentra "Martillo de bola"), o el término completo se parece al nombre aunque
  -- tenga errores de tipeo ("martilo"). <% usa el índice trigram del nombre.
  AND (sqlc.narg('palabras')::text[] IS NULL
       OR NOT EXISTS (
            SELECT 1 FROM unnest(sqlc.narg('palabras')::text[]) AS w(palabra)
            WHERE NOT (p.nombre ILIKE '%' || w.palabra || '%'
                       OR coalesce(p.marca, '') ILIKE '%' || w.palabra || '%'
                       OR p.sku ILIKE '%' || w.palabra || '%'))
       OR @termino::text <% p.nombre)
ORDER BY
  CASE WHEN @orden::text = 'relevancia' THEN word_similarity(@termino::text, p.nombre) END DESC,
  CASE WHEN @orden::text = 'nombre' THEN p.nombre END ASC,
  p.actualizado_en DESC, p.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarCatalogo :one
SELECT count(*)
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
WHERE p.activo AND p.bloqueado_en IS NULL
  AND (sqlc.narg('categoria_ids')::bigint[] IS NULL OR p.categoria_id = ANY(sqlc.narg('categoria_ids')::bigint[]))
  AND (sqlc.narg('proveedor_slug')::text IS NULL OR su.slug = sqlc.narg('proveedor_slug'))
  -- Búsqueda: cada palabra aparece en el nombre, la marca o el SKU ("martillo bola"
  -- encuentra "Martillo de bola"), o el término completo se parece al nombre aunque
  -- tenga errores de tipeo ("martilo"). <% usa el índice trigram del nombre.
  AND (sqlc.narg('palabras')::text[] IS NULL
       OR NOT EXISTS (
            SELECT 1 FROM unnest(sqlc.narg('palabras')::text[]) AS w(palabra)
            WHERE NOT (p.nombre ILIKE '%' || w.palabra || '%'
                       OR coalesce(p.marca, '') ILIKE '%' || w.palabra || '%'
                       OR p.sku ILIKE '%' || w.palabra || '%'))
       OR @termino::text <% p.nombre);

-- name: ObtenerProductoCatalogo :one
SELECT p.id, p.slug, p.sku, p.nombre, p.descripcion, p.marca, p.unidad_venta, p.precio, p.iva_pct,
       su.slug AS proveedor_slug, su.nombre AS proveedor_nombre, su.ciudad AS proveedor_ciudad,
       su.visibilidad_precios,
       c.slug AS categoria_slug, c.nombre AS categoria_nombre,
       coalesce((SELECT pi.url FROM producto_imagenes pi WHERE pi.producto_id = p.id ORDER BY pi.orden, pi.id LIMIT 1), '')::text AS imagen_url
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
LEFT JOIN categorias c ON c.id = p.categoria_id AND c.activa
WHERE su.slug = @proveedor_slug AND p.slug = @producto_slug
  AND p.activo AND p.bloqueado_en IS NULL;

-- Precios de varios productos visibles, con la visibilidad de su distribuidora.
-- name: PreciosCatalogo :many
SELECT p.id, p.precio, p.iva_pct, su.visibilidad_precios
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
WHERE p.id = ANY(@ids::bigint[]) AND p.activo AND p.bloqueado_en IS NULL;

-- Página del vendedor (la sucursal).
-- name: ObtenerProveedorCatalogo :one
SELECT su.slug, su.nombre, su.ciudad
FROM sucursales su
JOIN proveedores pr ON pr.id = su.proveedor_id AND pr.estado = 'verificado'
WHERE su.slug = @slug AND su.activa;

-- Varios productos visibles por id (carrito del navegador, sin sesión en la API).
-- name: ItemsCatalogo :many
SELECT p.id, p.slug, p.sku, p.nombre, p.marca, p.unidad_venta, p.precio, p.iva_pct,
       su.slug AS proveedor_slug, su.nombre AS proveedor_nombre, su.ciudad AS proveedor_ciudad,
       su.visibilidad_precios,
       c.slug AS categoria_slug, c.nombre AS categoria_nombre,
       coalesce((SELECT pi.url FROM producto_imagenes pi WHERE pi.producto_id = p.id ORDER BY pi.orden, pi.id LIMIT 1), '')::text AS imagen_url
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
LEFT JOIN categorias c ON c.id = p.categoria_id AND c.activa
WHERE p.id = ANY(@ids::bigint[]) AND p.activo AND p.bloqueado_en IS NULL;
