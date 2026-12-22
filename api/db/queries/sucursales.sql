-- Sucursales de una cuenta (docs/plan-fase1-sucursales.md).

-- Con sucursal_ids, solo esas (las que puede ver un miembro del equipo).
-- name: ListarSucursales :many
SELECT s.id, s.proveedor_id, s.nombre, s.slug, s.ciudad, s.direccion, s.whatsapp, s.email,
       s.visibilidad_precios, s.es_principal, s.activa, s.creado_en, s.actualizado_en, s.plazo_credito_defecto, s.prefijo_recibo, s.fecha_corte_cartera, s.prefijo_guia, s.prefijo_venta,
       (SELECT count(*) FROM productos p WHERE p.sucursal_id = s.id AND p.activo) AS productos_activos,
       (SELECT count(*) FROM pedidos_proveedor pp WHERE pp.sucursal_id = s.id) AS pedidos
FROM sucursales s
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR s.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR s.id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY s.es_principal DESC, s.nombre, s.id;

-- name: ObtenerSucursal :one
SELECT s.id, s.proveedor_id, s.nombre, s.slug, s.ciudad, s.direccion, s.whatsapp, s.email,
       s.visibilidad_precios, s.es_principal, s.activa, s.creado_en, s.actualizado_en, s.plazo_credito_defecto, s.prefijo_recibo, s.fecha_corte_cartera, s.prefijo_guia, s.prefijo_venta,
       (SELECT count(*) FROM productos p WHERE p.sucursal_id = s.id AND p.activo) AS productos_activos,
       (SELECT count(*) FROM pedidos_proveedor pp WHERE pp.sucursal_id = s.id) AS pedidos
FROM sucursales s
WHERE s.id = @id AND (sqlc.narg('proveedor_id')::bigint IS NULL OR s.proveedor_id = sqlc.narg('proveedor_id'));

-- name: CrearSucursal :one
INSERT INTO sucursales (proveedor_id, nombre, slug, ciudad, direccion, whatsapp, email, visibilidad_precios,
                        plazo_credito_defecto)
VALUES (@proveedor_id, @nombre, @slug, @ciudad, sqlc.narg('direccion'), sqlc.narg('whatsapp'), sqlc.narg('email'),
        @visibilidad_precios, @plazo_credito_defecto)
RETURNING id;

-- name: ActualizarSucursal :execrows
UPDATE sucursales
SET nombre = @nombre, slug = @slug, ciudad = @ciudad, direccion = sqlc.narg('direccion'),
    whatsapp = sqlc.narg('whatsapp'), email = sqlc.narg('email'), visibilidad_precios = @visibilidad_precios,
    plazo_credito_defecto = @plazo_credito_defecto, prefijo_recibo = @prefijo_recibo, prefijo_guia = @prefijo_guia, prefijo_venta = @prefijo_venta,
    fecha_corte_cartera = sqlc.narg('fecha_corte_cartera'), actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- 0 filas = no existe, es de otra cuenta o es la principal (que no se desactiva).
-- name: CambiarActivaSucursal :execrows
UPDATE sucursales SET activa = @activa, actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id AND (@activa::boolean OR NOT es_principal);

-- ---------------------------------------------------------------------------
-- Puente temporal (hasta que la tienda lea los datos de vendedor de la
-- sucursal, paso 4): la principal y la cuenta se mantienen iguales.
-- ---------------------------------------------------------------------------

-- name: SincronizarProveedorDesdePrincipal :exec
UPDATE proveedores p
SET nombre = s.nombre, ciudad = s.ciudad, direccion = s.direccion, whatsapp = s.whatsapp,
    email = s.email, visibilidad_precios = s.visibilidad_precios, actualizado_en = now()
FROM sucursales s
WHERE s.proveedor_id = p.id AND s.es_principal AND p.id = @proveedor_id;

-- name: SincronizarPrincipalDesdeProveedor :exec
UPDATE sucursales s
SET nombre = p.nombre, ciudad = p.ciudad, direccion = p.direccion, whatsapp = p.whatsapp,
    email = p.email, visibilidad_precios = p.visibilidad_precios, actualizado_en = now()
FROM proveedores p
WHERE s.proveedor_id = p.id AND s.es_principal AND p.id = @proveedor_id;
