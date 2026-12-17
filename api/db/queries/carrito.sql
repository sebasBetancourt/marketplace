-- Carrito de una ferretería con sesión. Siempre filtra por el cliente de la
-- sesión. Solo se agregan productos visibles en la tienda; si después dejan de
-- estarlo (desactivado, bloqueado, sucursal desactivada o cuenta suspendida),
-- siguen en el carrito marcados como no disponibles para que la ferretería los
-- vea y los quite. El vendedor es la sucursal.

-- name: ListarCarrito :many
SELECT ci.producto_id, ci.cantidad,
       p.slug, p.sku, p.nombre, p.marca, p.unidad_venta, p.precio, p.iva_pct,
       su.slug AS proveedor_slug, su.nombre AS proveedor_nombre, su.ciudad AS proveedor_ciudad,
       su.visibilidad_precios,
       c.slug AS categoria_slug, c.nombre AS categoria_nombre,
       (p.activo AND p.bloqueado_en IS NULL AND pr.estado = 'verificado' AND su.activa)::boolean AS disponible
FROM carrito_items ci
JOIN productos p ON p.id = ci.producto_id
JOIN proveedores pr ON pr.id = p.proveedor_id
JOIN sucursales su ON su.id = p.sucursal_id
LEFT JOIN categorias c ON c.id = p.categoria_id AND c.activa
WHERE ci.cliente_id = @cliente_id
ORDER BY su.nombre, su.id, ci.agregado_en, ci.producto_id;

-- Cantidad absoluta. 0 filas = el producto no existe o no está visible.
-- name: GuardarItemCarrito :execrows
INSERT INTO carrito_items (cliente_id, producto_id, cantidad)
SELECT @cliente_id, p.id, @cantidad
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
WHERE p.id = @producto_id AND p.activo AND p.bloqueado_en IS NULL
ON CONFLICT (cliente_id, producto_id) DO UPDATE SET cantidad = EXCLUDED.cantidad;

-- Suma a lo que ya había (fusión del carrito del navegador al ingresar), con tope.
-- name: SumarItemCarrito :execrows
INSERT INTO carrito_items (cliente_id, producto_id, cantidad)
SELECT @cliente_id, p.id, @cantidad
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
WHERE p.id = @producto_id AND p.activo AND p.bloqueado_en IS NULL
ON CONFLICT (cliente_id, producto_id)
DO UPDATE SET cantidad = LEAST(carrito_items.cantidad + EXCLUDED.cantidad, @maximo::integer);

-- name: QuitarItemCarrito :exec
DELETE FROM carrito_items WHERE cliente_id = @cliente_id AND producto_id = @producto_id;

-- name: VaciarCarrito :exec
DELETE FROM carrito_items WHERE cliente_id = @cliente_id;

-- Productos distintos en el carrito, sin contar uno (el que se está guardando).
-- name: ContarOtrosItemsCarrito :one
SELECT count(*) FROM carrito_items WHERE cliente_id = @cliente_id AND producto_id <> @producto_id;

-- name: ProductosEnCarrito :many
SELECT producto_id FROM carrito_items WHERE cliente_id = @cliente_id;

-- Sucursales del carrito que tienen bloqueada a la ferretería (D5): la tienda
-- avisa antes de enviar. La ferretería ve el motivo y el WhatsApp.
-- name: BloqueosEnCarrito :many
SELECT DISTINCT su.id, su.slug, su.nombre, su.whatsapp, pc.motivo_bloqueo
FROM carrito_items ci
JOIN productos p ON p.id = ci.producto_id
JOIN sucursales su ON su.id = p.sucursal_id
JOIN proveedor_clientes pc ON pc.sucursal_id = su.id AND pc.cliente_id = ci.cliente_id
WHERE ci.cliente_id = @cliente_id AND pc.bloqueado_en IS NOT NULL
ORDER BY su.nombre, su.id;
