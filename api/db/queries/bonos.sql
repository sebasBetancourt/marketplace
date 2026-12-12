-- Reglas de bono. Con proveedor_id: solo las de esa distribuidora; sin él
-- (superadmin): todas.

-- name: ListarReglasBono :many
SELECT r.id, r.proveedor_id, pr.nombre AS proveedor_nombre, r.nombre, r.alcance,
       r.producto_id, p.nombre AS producto_nombre, p.sku AS producto_sku, p.precio AS producto_precio,
       r.categoria_id, c.nombre AS categoria_nombre,
       r.cantidad_minima, r.porcentaje_bp, r.vigente_desde, r.vigente_hasta, r.vence_dias, r.activa,
       r.creado_en, r.actualizado_en,
       (r.activa AND r.vigente_desde <= (now() AT TIME ZONE 'America/Bogota')::date AND (r.vigente_hasta IS NULL OR r.vigente_hasta >= (now() AT TIME ZONE 'America/Bogota')::date))::boolean AS vigente
FROM reglas_bono r
JOIN proveedores pr ON pr.id = r.proveedor_id
LEFT JOIN productos p ON p.id = r.producto_id
LEFT JOIN categorias c ON c.id = r.categoria_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR r.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('activa')::boolean IS NULL OR r.activa = sqlc.narg('activa'))
ORDER BY r.activa DESC, r.actualizado_en DESC, r.id DESC;

-- name: ObtenerReglaBono :one
SELECT r.id, r.proveedor_id, pr.nombre AS proveedor_nombre, r.nombre, r.alcance,
       r.producto_id, p.nombre AS producto_nombre, p.sku AS producto_sku, p.precio AS producto_precio,
       r.categoria_id, c.nombre AS categoria_nombre,
       r.cantidad_minima, r.porcentaje_bp, r.vigente_desde, r.vigente_hasta, r.vence_dias, r.activa,
       r.creado_en, r.actualizado_en,
       (r.activa AND r.vigente_desde <= (now() AT TIME ZONE 'America/Bogota')::date AND (r.vigente_hasta IS NULL OR r.vigente_hasta >= (now() AT TIME ZONE 'America/Bogota')::date))::boolean AS vigente
FROM reglas_bono r
JOIN proveedores pr ON pr.id = r.proveedor_id
LEFT JOIN productos p ON p.id = r.producto_id
LEFT JOIN categorias c ON c.id = r.categoria_id
WHERE r.id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR r.proveedor_id = sqlc.narg('proveedor_id'));

-- name: CrearReglaBono :one
INSERT INTO reglas_bono (proveedor_id, nombre, alcance, producto_id, categoria_id, cantidad_minima,
                         porcentaje_bp, vigente_desde, vigente_hasta, vence_dias, activa, creado_por)
VALUES (@proveedor_id, @nombre, @alcance, sqlc.narg('producto_id'), sqlc.narg('categoria_id'), @cantidad_minima,
        @porcentaje_bp, @vigente_desde, sqlc.narg('vigente_hasta'), sqlc.narg('vence_dias'), @activa, @creado_por)
RETURNING id;

-- name: ActualizarReglaBono :execrows
UPDATE reglas_bono
SET nombre = @nombre, alcance = @alcance, producto_id = sqlc.narg('producto_id'), categoria_id = sqlc.narg('categoria_id'),
    cantidad_minima = @cantidad_minima, porcentaje_bp = @porcentaje_bp, vigente_desde = @vigente_desde,
    vigente_hasta = sqlc.narg('vigente_hasta'), vence_dias = sqlc.narg('vence_dias'), activa = @activa,
    actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- El producto debe ser de la distribuidora (aunque esté inactivo).
-- name: ProductoEsDeProveedor :one
SELECT EXISTS (SELECT 1 FROM productos WHERE id = @id AND proveedor_id = @proveedor_id);
