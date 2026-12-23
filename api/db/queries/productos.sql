-- Filtros opcionales: un NULL no filtra. El proveedor siempre filtra por su
-- proveedor_id (lo fuerza el servicio, no el cliente).
-- estado: 'activo' (visible si el proveedor no está suspendido), 'inactivo'
-- (lo apagó el proveedor) o 'bloqueado' (lo bloqueó el superadmin).
-- name: ListarProductos :many
SELECT p.id, p.proveedor_id, pr.nombre AS proveedor_nombre, p.sucursal_id, su.nombre AS sucursal_nombre,
       p.categoria_id, c.nombre AS categoria_nombre,
       p.sku, p.nombre, p.marca, p.unidad_venta, p.unidad_dian, p.precio, p.iva_pct, p.stock, p.stock_minimo, p.costo_promedio, p.activo,
       p.bloqueado_en, p.motivo_bloqueo, p.actualizado_en
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id
JOIN sucursales su ON su.id = p.sucursal_id
LEFT JOIN categorias c ON c.id = p.categoria_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  -- Una categoría principal incluye sus subcategorías.
  AND (sqlc.narg('categoria_id')::bigint IS NULL OR p.categoria_id = sqlc.narg('categoria_id')
       OR p.categoria_id IN (SELECT ch.id FROM categorias ch WHERE ch.padre_id = sqlc.narg('categoria_id')))
  AND (sqlc.narg('estado')::text IS NULL
       OR (sqlc.narg('estado') = 'activo' AND p.activo AND p.bloqueado_en IS NULL)
       OR (sqlc.narg('estado') = 'inactivo' AND NOT p.activo AND p.bloqueado_en IS NULL)
       OR (sqlc.narg('estado') = 'bloqueado' AND p.bloqueado_en IS NOT NULL))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR p.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR p.sku ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR p.marca ILIKE '%' || sqlc.narg('busqueda') || '%')
  -- stock: agotado (0 o menos), bajo (en el mínimo o por debajo, sin agotar) o disponible.
  AND (sqlc.narg('stock')::text IS NULL
       OR (sqlc.narg('stock') = 'agotado' AND p.stock <= 0)
       OR (sqlc.narg('stock') = 'bajo' AND p.stock > 0 AND p.stock_minimo > 0 AND p.stock <= p.stock_minimo)
       OR (sqlc.narg('stock') = 'disponible' AND p.stock > 0))
-- orden: recientes (por defecto), nombre, precio_asc, precio_desc, stock_asc.
ORDER BY
  CASE WHEN sqlc.arg('orden')::text = 'nombre' THEN p.nombre END ASC,
  CASE WHEN sqlc.arg('orden')::text = 'precio_asc' THEN p.precio END ASC NULLS LAST,
  CASE WHEN sqlc.arg('orden')::text = 'precio_desc' THEN p.precio END DESC NULLS LAST,
  CASE WHEN sqlc.arg('orden')::text = 'stock_asc' THEN p.stock END ASC,
  p.actualizado_en DESC, p.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarProductos :one
SELECT count(*)
FROM productos p
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  -- Una categoría principal incluye sus subcategorías.
  AND (sqlc.narg('categoria_id')::bigint IS NULL OR p.categoria_id = sqlc.narg('categoria_id')
       OR p.categoria_id IN (SELECT ch.id FROM categorias ch WHERE ch.padre_id = sqlc.narg('categoria_id')))
  AND (sqlc.narg('estado')::text IS NULL
       OR (sqlc.narg('estado') = 'activo' AND p.activo AND p.bloqueado_en IS NULL)
       OR (sqlc.narg('estado') = 'inactivo' AND NOT p.activo AND p.bloqueado_en IS NULL)
       OR (sqlc.narg('estado') = 'bloqueado' AND p.bloqueado_en IS NOT NULL))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR p.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR p.sku ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR p.marca ILIKE '%' || sqlc.narg('busqueda') || '%')
  -- stock: agotado (0 o menos), bajo (en el mínimo o por debajo, sin agotar) o disponible.
  AND (sqlc.narg('stock')::text IS NULL
       OR (sqlc.narg('stock') = 'agotado' AND p.stock <= 0)
       OR (sqlc.narg('stock') = 'bajo' AND p.stock > 0 AND p.stock_minimo > 0 AND p.stock <= p.stock_minimo)
       OR (sqlc.narg('stock') = 'disponible' AND p.stock > 0));

-- name: ObtenerProducto :one
SELECT p.id, p.proveedor_id, pr.nombre AS proveedor_nombre, p.sucursal_id, su.nombre AS sucursal_nombre,
       p.categoria_id, c.nombre AS categoria_nombre,
       p.sku, p.nombre, p.slug, p.descripcion, p.marca, p.unidad_venta, p.unidad_dian, p.precio, p.iva_pct, p.stock, p.stock_minimo, p.costo_promedio, p.activo,
       p.bloqueado_en, p.motivo_bloqueo, p.creado_en, p.actualizado_en
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id
JOIN sucursales su ON su.id = p.sucursal_id
LEFT JOIN categorias c ON c.id = p.categoria_id
WHERE p.id = @id;

-- name: CrearProducto :one
INSERT INTO productos (proveedor_id, sucursal_id, categoria_id, sku, nombre, slug, descripcion, marca, unidad_venta, unidad_dian, precio, iva_pct, stock, activo)
VALUES (@proveedor_id, @sucursal_id, @categoria_id, @sku, @nombre, @slug, @descripcion, @marca, @unidad_venta, @unidad_dian, @precio, @iva_pct, @stock, @activo)
RETURNING id;

-- El slug no cambia al editar: es la URL pública y la que usan las pautas.
-- name: ActualizarProducto :exec
UPDATE productos
SET categoria_id = @categoria_id, sku = @sku, nombre = @nombre, descripcion = @descripcion, marca = @marca,
    unidad_venta = @unidad_venta, unidad_dian = @unidad_dian, precio = @precio, iva_pct = @iva_pct, activo = @activo, actualizado_en = now()
WHERE id = @id;

-- name: BloquearProducto :exec
UPDATE productos
SET bloqueado_en = now(), bloqueado_por = @bloqueado_por, motivo_bloqueo = @motivo, actualizado_en = now()
WHERE id = @id;

-- name: DesbloquearProducto :exec
UPDATE productos
SET bloqueado_en = NULL, bloqueado_por = NULL, motivo_bloqueo = NULL, actualizado_en = now()
WHERE id = @id;

-- SKU y slug son únicos por sucursal.
-- name: ExisteSlugProducto :one
SELECT EXISTS (SELECT 1 FROM productos WHERE sucursal_id = @sucursal_id AND slug = @slug);

-- name: ObtenerProductoPorSKU :one
SELECT id FROM productos WHERE sucursal_id = @sucursal_id AND sku = @sku;

-- Sucursal de la cuenta (para validar la que manda el panel). Con es_principal, la principal.
-- name: SucursalDeCuenta :one
SELECT id, nombre, activa, es_principal FROM sucursales
WHERE proveedor_id = @proveedor_id
  AND (sqlc.narg('id')::bigint IS NULL OR id = sqlc.narg('id'))
  AND (sqlc.narg('id')::bigint IS NOT NULL OR es_principal);

-- name: CrearProductoImagen :one
INSERT INTO producto_imagenes (producto_id, url, orden)
VALUES (@producto_id, @url, @orden)
RETURNING id, producto_id, url, orden, creado_en;

-- name: ListarProductoImagenes :many
SELECT id, producto_id, url, orden, creado_en
FROM producto_imagenes
WHERE producto_id = ANY(@ids::bigint[])
ORDER BY producto_id, orden, id;

-- name: ObtenerProductoImagen :one
SELECT id, producto_id, url, orden, creado_en
FROM producto_imagenes
WHERE id = @id;

-- name: BorrarProductoImagen :exec
DELETE FROM producto_imagenes WHERE id = @id;

-- name: ContarProductoImagenes :one
SELECT count(*) FROM producto_imagenes WHERE producto_id = @producto_id;

-- name: MaxOrdenProductoImagen :one
SELECT coalesce(max(orden), -1)::int FROM producto_imagenes WHERE producto_id = @producto_id;

-- name: RegistrarMovimientoStock :exec
INSERT INTO movimientos_stock (producto_id, cantidad, motivo, pedido_proveedor_id, usuario_id, nota, stock_resultante)
VALUES (@producto_id, @cantidad, @motivo, @pedido_proveedor_id, @usuario_id, @nota, @stock_resultante);

-- name: ListarCategorias :many
SELECT id, nombre, slug, padre_id
FROM categorias
WHERE activa
ORDER BY orden, nombre;
