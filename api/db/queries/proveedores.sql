-- name: CrearProveedor :one
INSERT INTO proveedores (nombre, slug, nit, ciudad, direccion, whatsapp, email)
VALUES (@nombre, @slug, @nit, @ciudad, @direccion, @whatsapp, @email)
RETURNING id;

-- El slug de la tienda es el de la sucursal; se revisa también en proveedores
-- porque la principal hereda el de su cuenta.
-- name: ExisteSlugProveedor :one
SELECT (EXISTS (SELECT 1 FROM proveedores p WHERE p.slug = @slug)
     OR EXISTS (SELECT 1 FROM sucursales s WHERE s.slug = @slug))::boolean AS existe;

-- Sucursal principal de una cuenta nueva, con los datos de vendedor de la cuenta.
-- name: CrearSucursalPrincipal :one
INSERT INTO sucursales (proveedor_id, nombre, slug, ciudad, direccion, whatsapp, email, visibilidad_precios, es_principal)
SELECT p.id, p.nombre, p.slug, p.ciudad, p.direccion, p.whatsapp, p.email, p.visibilidad_precios, true
FROM proveedores p WHERE p.id = @proveedor_id
RETURNING id;

-- Perfiles de permisos de partida de una cuenta nueva (los mismos que dejan las migraciones 00009, 00012, 00013, 00014 y 00015).
-- name: CrearPerfilesPartida :exec
INSERT INTO perfiles_permiso (proveedor_id, nombre, permisos)
SELECT @proveedor_id, v.nombre, v.permisos
FROM (VALUES
    ('Despachador', ARRAY['pedidos:ver', 'pedidos:gestionar', 'stock:ver', 'despachos:ver', 'despachos:gestionar']),
    ('Cartera',     ARRAY['clientes:ver', 'pedidos:ver', 'cartera:ver', 'cartera:gestionar']),
    ('Cajero',      ARRAY['productos:ver', 'stock:ver', 'cartera:ver', 'cartera:gestionar', 'mostrador:ver', 'mostrador:vender', 'caja:ver', 'facturacion:ver', 'facturacion:gestionar', 'compras:ver', 'compras:gestionar', 'informes:ver', 'informes:exportar']),
    ('Contador',    ARRAY['pedidos:ver', 'clientes:ver', 'stock:ver', 'bonos:ver', 'mostrador:ver', 'caja:ver', 'facturacion:ver', 'facturacion:gestionar',
                          'compras:ver', 'compras:gestionar', 'informes:ver', 'informes:exportar'])
) AS v (nombre, permisos);

-- Categorías de egreso de partida de una cuenta nueva (las mismas que deja la migración 00014).
-- name: CrearCategoriasEgresoPartida :exec
INSERT INTO categorias_egreso (proveedor_id, nombre)
SELECT @proveedor_id, c.nombre
FROM (VALUES ('Arriendo'), ('Servicios públicos'), ('Transporte'), ('Nómina'), ('Compras de mercancía'),
             ('Pagos a proveedores'), ('Mantenimiento'), ('Papelería y aseo'), ('Impuestos'), ('Otros')) AS c (nombre);

-- ---------------------------------------------------------------------------
-- Administración (superadmin) y "Mi distribuidora"
-- ---------------------------------------------------------------------------

-- name: ListarProveedoresAdmin :many
SELECT pr.id, pr.nombre, pr.slug, pr.ciudad, pr.estado, pr.visibilidad_precios, pr.creado_en,
       (SELECT count(*) FROM productos p WHERE p.proveedor_id = pr.id AND p.activo AND p.bloqueado_en IS NULL) AS productos_activos,
       (SELECT count(*) FROM pedidos_proveedor pp WHERE pp.proveedor_id = pr.id) AS pedidos,
       (SELECT count(*) FROM usuarios u WHERE u.proveedor_id = pr.id AND u.activo) AS usuarios
FROM proveedores pr
WHERE (sqlc.narg('estado')::estado_proveedor IS NULL OR pr.estado = sqlc.narg('estado'))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR pr.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR pr.nit ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR pr.ciudad ILIKE '%' || sqlc.narg('busqueda') || '%')
ORDER BY pr.nombre, pr.id
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarProveedoresAdmin :one
SELECT count(*) FROM proveedores pr
WHERE (sqlc.narg('estado')::estado_proveedor IS NULL OR pr.estado = sqlc.narg('estado'))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR pr.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR pr.nit ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR pr.ciudad ILIKE '%' || sqlc.narg('busqueda') || '%');

-- name: ContarProveedoresPorEstado :many
SELECT estado, count(*) AS cantidad FROM proveedores GROUP BY estado;

-- name: ObtenerProveedorAdmin :one
SELECT pr.id, pr.nombre, pr.slug, pr.nit, pr.ciudad, pr.direccion, pr.whatsapp, pr.email, pr.estado,
       pr.visibilidad_precios, pr.creado_en, pr.actualizado_en,
       pr.suspendido_en, pr.motivo_suspension, u.nombre AS suspendido_por_nombre,
       (SELECT count(*) FROM productos p WHERE p.proveedor_id = pr.id AND p.activo AND p.bloqueado_en IS NULL) AS productos_activos,
       (SELECT count(*) FROM pedidos_proveedor pp WHERE pp.proveedor_id = pr.id) AS pedidos,
       (SELECT count(*) FROM usuarios us WHERE us.proveedor_id = pr.id AND us.activo) AS usuarios,
       (SELECT count(DISTINCT pc.cliente_id) FROM proveedor_clientes pc WHERE pc.proveedor_id = pr.id) AS clientes
FROM proveedores pr
LEFT JOIN usuarios u ON u.id = pr.suspendido_por
WHERE pr.id = @id;

-- El slug no cambia: rompería los enlaces de la tienda y de las pautas.
-- name: ActualizarProveedor :exec
UPDATE proveedores
SET nombre = @nombre, nit = @nit, ciudad = @ciudad, direccion = @direccion, whatsapp = @whatsapp,
    email = @email, visibilidad_precios = @visibilidad_precios, actualizado_en = now()
WHERE id = @id;

-- 0 filas = ya estaba suspendida.
-- name: SuspenderProveedor :execrows
UPDATE proveedores
SET estado = 'suspendido', suspendido_en = now(), suspendido_por = @suspendido_por,
    motivo_suspension = @motivo, actualizado_en = now()
WHERE id = @id AND estado <> 'suspendido';

-- 0 filas = no estaba suspendida.
-- name: ReactivarProveedor :execrows
UPDATE proveedores
SET estado = 'verificado', suspendido_en = NULL, suspendido_por = NULL, motivo_suspension = NULL,
    actualizado_en = now()
WHERE id = @id AND estado = 'suspendido';
