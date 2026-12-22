-- Mostrador (docs/plan-fase5-mostrador-caja.md): búsqueda, ventas, anulaciones y devoluciones.

-- Búsqueda rápida en la sucursal: el SKU exacto primero, después por nombre.
-- name: BuscarProductosMostrador :many
SELECT p.id, p.sku, p.nombre, p.unidad_venta, p.precio, p.iva_pct, p.stock
FROM productos p
WHERE p.sucursal_id = @sucursal_id AND p.proveedor_id = @proveedor_id AND p.activo AND p.bloqueado_en IS NULL
  AND (p.sku ILIKE @q || '%' OR p.nombre ILIKE '%' || @q || '%')
ORDER BY (lower(p.sku) = lower(@q)) DESC, (p.sku ILIKE @q || '%') DESC, p.nombre
LIMIT 20;

-- Los productos de la venta, bloqueados: el stock se descuenta en la misma transacción.
-- name: ProductosParaVenta :many
SELECT p.id, p.sku, p.nombre, p.unidad_venta, p.precio, p.iva_pct, p.stock
FROM productos p
WHERE p.id = ANY(@ids::bigint[]) AND p.sucursal_id = @sucursal_id AND p.proveedor_id = @proveedor_id
  AND p.activo AND p.bloqueado_en IS NULL
ORDER BY p.id
FOR UPDATE;

-- name: PrefijoVenta :one
SELECT prefijo_venta FROM sucursales WHERE id = @id;

-- name: CrearVentaMostrador :one
INSERT INTO ventas_mostrador (
    proveedor_id, sucursal_id, turno_id, prefijo, numero, cliente_id, subtotal, descuento, iva, total,
    efectivo_recibido, notas, creado_por
) VALUES (
    @proveedor_id, @sucursal_id, @turno_id, @prefijo, @numero, sqlc.narg('cliente_id'), @subtotal, @descuento, @iva, @total,
    sqlc.narg('efectivo_recibido'), sqlc.narg('notas'), @creado_por
)
RETURNING id;

-- name: CrearDetalleVentaMostrador :exec
INSERT INTO detalle_venta_mostrador (
    venta_id, producto_id, sku, nombre, unidad, cantidad, precio_lista, precio, iva_pct, base, iva, total, sin_stock
) VALUES (
    @venta_id, @producto_id, @sku, @nombre, @unidad, @cantidad, sqlc.narg('precio_lista'), @precio, @iva_pct, @base, @iva, @total, @sin_stock
);

-- El mostrador mueve el stock sin el tope de cero (D3); stock.Registrar sigue con él.
-- name: MoverStockMostrador :one
UPDATE productos SET stock = stock + @cantidad, actualizado_en = now()
WHERE id = @id
RETURNING stock;

-- name: CrearMovimientoStockMostrador :exec
INSERT INTO movimientos_stock (producto_id, cantidad, motivo, usuario_id, nota, venta_mostrador_id, stock_resultante)
VALUES (@producto_id, @cantidad, @motivo, @usuario_id, sqlc.narg('nota'), @venta_id, @stock_resultante);

-- name: VentaParaCambio :one
SELECT id, proveedor_id, sucursal_id, prefijo, numero, total, anulada_en, creado_en, factura_id
FROM ventas_mostrador WHERE id = @id
FOR UPDATE;

-- name: AnularVentaMostrador :exec
UPDATE ventas_mostrador SET anulada_en = now(), anulada_por = @usuario_id, motivo_anulacion = @motivo
WHERE id = @id AND anulada_en IS NULL;

-- name: ObtenerVentaMostrador :one
SELECT v.id, v.proveedor_id, v.sucursal_id, s.nombre AS sucursal, s.whatsapp AS sucursal_whatsapp, v.turno_id,
       v.prefijo, v.numero, v.cliente_id, c.razon_social AS cliente, c.tipo_documento, c.nit, c.dv,
       v.subtotal, v.descuento, v.iva, v.total, v.efectivo_recibido, v.notas,
       v.anulada_en, v.motivo_anulacion, v.creado_en, u.nombre AS cajero,
       v.factura_id, f.numero AS factura_numero, f.estado AS factura_estado, f.ambiente AS factura_ambiente,
       EXISTS (SELECT 1 FROM devoluciones_mostrador dm WHERE dm.venta_id = v.id AND dm.requiere_nota AND dm.nota_credito_id IS NULL)::boolean AS nota_pendiente
FROM ventas_mostrador v
JOIN sucursales s ON s.id = v.sucursal_id
JOIN usuarios u ON u.id = v.creado_por
LEFT JOIN clientes c ON c.id = v.cliente_id
LEFT JOIN documentos_electronicos f ON f.id = v.factura_id
WHERE v.id = @id;

-- Las líneas con lo ya devuelto de cada una.
-- name: LineasVentaMostrador :many
SELECT d.id, d.producto_id, d.sku, d.nombre, d.unidad, d.cantidad, d.precio_lista, d.precio, d.iva_pct,
       d.base, d.iva, d.total, d.sin_stock,
       coalesce((SELECT sum(dd.cantidad) FROM detalle_devolucion_mostrador dd WHERE dd.detalle_id = d.id), 0)::integer AS devuelto,
       coalesce((SELECT sum(dd.total) FROM detalle_devolucion_mostrador dd WHERE dd.detalle_id = d.id), 0)::bigint AS total_devuelto
FROM detalle_venta_mostrador d
WHERE d.venta_id = @venta_id
ORDER BY d.id;

-- Cómo se pagó: los movimientos de caja de la venta.
-- name: PagosVentaMostrador :many
SELECT m.medio, m.cuenta_bancaria_id, cb.banco, cb.numero, m.valor
FROM movimientos_caja m
LEFT JOIN cuentas_bancarias cb ON cb.id = m.cuenta_bancaria_id
WHERE m.venta_id = @venta_id AND m.origen = 'venta'
ORDER BY m.id;

-- name: DevolucionesVentaMostrador :many
SELECT d.id, d.total, d.motivo, d.creado_en, u.nombre AS creado_por,
       (SELECT m.medio FROM movimientos_caja m WHERE m.devolucion_id = d.id LIMIT 1)::text AS medio
FROM devoluciones_mostrador d
JOIN usuarios u ON u.id = d.creado_por
WHERE d.venta_id = @venta_id
ORDER BY d.id;

-- name: ContarDevolucionesVenta :one
SELECT count(*)::integer FROM devoluciones_mostrador WHERE venta_id = @venta_id;

-- name: CrearDevolucionMostrador :one
INSERT INTO devoluciones_mostrador (proveedor_id, sucursal_id, venta_id, total, motivo, creado_por)
VALUES (@proveedor_id, @sucursal_id, @venta_id, @total, @motivo, @creado_por)
RETURNING id;

-- name: CrearDetalleDevolucionMostrador :exec
INSERT INTO detalle_devolucion_mostrador (devolucion_id, detalle_id, cantidad, total)
VALUES (@devolucion_id, @detalle_id, @cantidad, @total);

-- name: ListarVentasMostrador :many
SELECT v.id, v.sucursal_id, s.nombre AS sucursal, v.turno_id, v.prefijo, v.numero, v.creado_en,
       c.razon_social AS cliente, v.total, v.anulada_en, u.nombre AS cajero,
       coalesce((SELECT sum(d.total) FROM devoluciones_mostrador d WHERE d.venta_id = v.id), 0)::bigint AS devuelto,
       coalesce((SELECT string_agg(DISTINCT m.medio, ',') FROM movimientos_caja m WHERE m.venta_id = v.id AND m.origen = 'venta'), '')::text AS medios,
       count(*) OVER ()::integer AS total_filas
FROM ventas_mostrador v
JOIN sucursales s ON s.id = v.sucursal_id
JOIN usuarios u ON u.id = v.creado_por
LEFT JOIN clientes c ON c.id = v.cliente_id
WHERE v.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR v.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('turno_id')::bigint IS NULL OR v.turno_id = sqlc.narg('turno_id'))
  AND (sqlc.narg('q')::text IS NULL OR (v.prefijo || '-' || lpad(v.numero::text, 4, '0')) ILIKE '%' || sqlc.narg('q') || '%'
       OR c.razon_social ILIKE '%' || sqlc.narg('q') || '%')
ORDER BY v.creado_en DESC, v.id DESC
LIMIT @limite OFFSET @desplazamiento;
