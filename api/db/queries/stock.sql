-- Inventario de una distribuidora (o todas, si proveedor_id es NULL).
-- estado: agotado (stock <= 0), bajo (mínimo > 0 y 0 < stock <= mínimo) u ok.
-- name: ListarInventario :many
SELECT p.id, p.proveedor_id, pr.nombre AS proveedor_nombre, p.sucursal_id, su.nombre AS sucursal_nombre,
       p.sku, p.nombre, p.unidad_venta,
       p.stock, p.stock_minimo, p.costo_promedio,
       (p.stock::bigint * coalesce(p.costo_promedio, 0))::bigint AS valor,
       CASE
           WHEN p.stock <= 0 THEN 'agotado'
           WHEN p.stock_minimo > 0 AND p.stock <= p.stock_minimo THEN 'bajo'
           ELSE 'ok'
       END AS estado
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id
JOIN sucursales su ON su.id = p.sucursal_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('estado')::text IS NULL
       OR (sqlc.narg('estado') = 'agotado' AND p.stock <= 0)
       OR (sqlc.narg('estado') = 'bajo' AND p.stock_minimo > 0 AND p.stock > 0 AND p.stock <= p.stock_minimo)
       OR (sqlc.narg('estado') = 'ok' AND p.stock > 0 AND (p.stock_minimo = 0 OR p.stock > p.stock_minimo)))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR p.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR p.sku ILIKE '%' || sqlc.narg('busqueda') || '%')
ORDER BY
    CASE
        WHEN p.stock <= 0 THEN 0
        WHEN p.stock_minimo > 0 AND p.stock <= p.stock_minimo THEN 1
        ELSE 2
    END,
    p.nombre, p.id
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarInventario :one
SELECT count(*)
FROM productos p
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('estado')::text IS NULL
       OR (sqlc.narg('estado') = 'agotado' AND p.stock <= 0)
       OR (sqlc.narg('estado') = 'bajo' AND p.stock_minimo > 0 AND p.stock > 0 AND p.stock <= p.stock_minimo)
       OR (sqlc.narg('estado') = 'ok' AND p.stock > 0 AND (p.stock_minimo = 0 OR p.stock > p.stock_minimo)))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR p.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR p.sku ILIKE '%' || sqlc.narg('busqueda') || '%');

-- name: ResumenInventario :one
SELECT count(*)::bigint AS productos,
       count(*) FILTER (WHERE p.stock_minimo > 0 AND p.stock > 0 AND p.stock <= p.stock_minimo)::bigint AS bajos,
       count(*) FILTER (WHERE p.stock <= 0)::bigint AS agotados,
       coalesce(sum(p.stock::bigint * coalesce(p.costo_promedio, 0)), 0)::bigint AS valor
FROM productos p
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]));

-- name: ProductoParaMovimiento :one
SELECT id, proveedor_id, sucursal_id, sku, nombre, stock, stock_minimo, costo_promedio
FROM productos
WHERE id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
FOR UPDATE;

-- name: ProductoPorSKUParaMovimiento :one
SELECT id, proveedor_id, sucursal_id, sku, nombre, stock, stock_minimo, costo_promedio
FROM productos
WHERE sucursal_id = @sucursal_id AND sku = @sku
FOR UPDATE;

-- name: ActualizarStockProducto :exec
UPDATE productos
SET stock = @stock, costo_promedio = sqlc.narg('costo_promedio'), actualizado_en = now()
WHERE id = @id;

-- name: InsertarMovimientoStock :one
INSERT INTO movimientos_stock (producto_id, cantidad, motivo, pedido_proveedor_id, usuario_id, nota, costo_unitario, stock_resultante)
VALUES (@producto_id, @cantidad, @motivo, @pedido_proveedor_id, @usuario_id, @nota, sqlc.narg('costo_unitario'), @stock_resultante)
RETURNING id;

-- name: FijarStockMinimo :execrows
UPDATE productos
SET stock_minimo = @stock_minimo, actualizado_en = now()
WHERE id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]));

-- name: ListarMovimientosStock :many
SELECT m.id, m.producto_id, p.sku, p.nombre AS producto_nombre, p.proveedor_id, pr.nombre AS proveedor_nombre,
       su.nombre AS sucursal_nombre,
       m.cantidad, m.motivo, m.pedido_proveedor_id, m.costo_unitario, m.stock_resultante,
       m.nota, m.creado_en, u.nombre AS usuario_nombre
FROM movimientos_stock m
JOIN productos p ON p.id = m.producto_id
JOIN proveedores pr ON pr.id = p.proveedor_id
JOIN sucursales su ON su.id = p.sucursal_id
JOIN usuarios u ON u.id = m.usuario_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('producto_id')::bigint IS NULL OR m.producto_id = sqlc.narg('producto_id'))
  AND (sqlc.narg('motivo')::motivo_movimiento_stock IS NULL OR m.motivo = sqlc.narg('motivo'))
  AND (sqlc.narg('desde')::timestamptz IS NULL OR m.creado_en >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::timestamptz IS NULL OR m.creado_en < sqlc.narg('hasta'))
ORDER BY m.creado_en DESC, m.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarMovimientosStock :one
SELECT count(*)
FROM movimientos_stock m
JOIN productos p ON p.id = m.producto_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR p.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR p.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('producto_id')::bigint IS NULL OR m.producto_id = sqlc.narg('producto_id'))
  AND (sqlc.narg('motivo')::motivo_movimiento_stock IS NULL OR m.motivo = sqlc.narg('motivo'))
  AND (sqlc.narg('desde')::timestamptz IS NULL OR m.creado_en >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::timestamptz IS NULL OR m.creado_en < sqlc.narg('hasta'));

-- name: HaySalidaDeSubpedido :one
SELECT EXISTS (
    SELECT 1 FROM movimientos_stock
    WHERE pedido_proveedor_id = @pedido_proveedor_id AND motivo = 'salida_pedido'
);

-- name: SubpedidoParaStock :one
SELECT id, proveedor_id, sucursal_id, estado
FROM pedidos_proveedor
WHERE id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'));

-- name: DetalleSubpedidoParaStock :many
SELECT d.producto_id, d.sku, d.nombre, d.cantidad, p.stock
FROM detalle_pedido d
JOIN productos p ON p.id = d.producto_id
WHERE d.pedido_proveedor_id = @pedido_proveedor_id
ORDER BY d.id;
