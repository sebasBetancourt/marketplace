-- name: CrearCliente :one
INSERT INTO clientes (razon_social, nit, ciudad, direccion, telefono, email, acepta_datos_en)
VALUES (@razon_social, @nit, @ciudad, @direccion, @telefono, @email, @acepta_datos_en)
RETURNING id;

-- ---------------------------------------------------------------------------
-- "Mis clientes" (dashboard)
-- Con proveedor_id: solo las ferreterías vinculadas a sus sucursales visibles
-- (les pidieron o las registraron) y solo sus pedidos con ellas.
-- Sin proveedor_id (superadmin): todas, con todos sus pedidos.
-- ---------------------------------------------------------------------------

-- name: ListarClientes :many
SELECT c.id, c.razon_social, c.nit, c.ciudad, c.telefono, c.email, c.estado, c.creado_en,
       coalesce(pc.origen::text, '')::text AS origen, pc.creado_en AS vinculado_en,
       (SELECT count(*) FROM pedidos_proveedor pp JOIN pedidos p ON p.id = pp.pedido_id
         WHERE p.cliente_id = c.id
           AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
           AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))) AS pedidos,
       (SELECT max(pp.creado_en) FROM pedidos_proveedor pp JOIN pedidos p ON p.id = pp.pedido_id
         WHERE p.cliente_id = c.id
           AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
           AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])))::timestamptz AS ultimo_pedido_en,
       EXISTS (SELECT 1 FROM usuarios u WHERE u.cliente_id = c.id) AS tiene_cuenta,
       -- Sucursales (visibles) donde es cliente.
       (SELECT coalesce(array_agg(su.nombre ORDER BY su.nombre), '{}') FROM proveedor_clientes pc2
        JOIN sucursales su ON su.id = pc2.sucursal_id
        WHERE pc2.cliente_id = c.id AND pc2.proveedor_id = sqlc.narg('proveedor_id')
          AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc2.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])))::text[] AS sucursales
FROM clientes c
LEFT JOIN LATERAL (
    -- El primer vínculo con las sucursales visibles (con el origen pedido, si se filtra).
    SELECT pc.origen, pc.creado_en FROM proveedor_clientes pc
    WHERE pc.cliente_id = c.id AND pc.proveedor_id = sqlc.narg('proveedor_id')
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen = sqlc.narg('origen'))
    ORDER BY pc.creado_en LIMIT 1
) pc ON true
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.creado_en IS NOT NULL)
  AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen IS NOT NULL)
  AND (sqlc.narg('busqueda')::text IS NULL
       OR c.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.nit ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.ciudad ILIKE '%' || sqlc.narg('busqueda') || '%')
ORDER BY ultimo_pedido_en DESC NULLS LAST, c.razon_social, c.id
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarClientes :one
SELECT count(*)
FROM clientes c
LEFT JOIN LATERAL (
    -- El primer vínculo con las sucursales visibles (con el origen pedido, si se filtra).
    SELECT pc.origen, pc.creado_en FROM proveedor_clientes pc
    WHERE pc.cliente_id = c.id AND pc.proveedor_id = sqlc.narg('proveedor_id')
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen = sqlc.narg('origen'))
    ORDER BY pc.creado_en LIMIT 1
) pc ON true
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.creado_en IS NOT NULL)
  AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen IS NOT NULL)
  AND (sqlc.narg('busqueda')::text IS NULL
       OR c.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.nit ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.ciudad ILIKE '%' || sqlc.narg('busqueda') || '%');

-- name: ObtenerClientePanel :one
SELECT c.id, c.razon_social, c.nit, c.ciudad, c.direccion, c.telefono, c.email, c.estado, c.creado_en,
       c.acepta_datos_en, coalesce(pc.origen::text, '')::text AS origen, pc.creado_en AS vinculado_en,
       EXISTS (SELECT 1 FROM usuarios u WHERE u.cliente_id = c.id) AS tiene_cuenta,
       (SELECT coalesce(array_agg(su.nombre ORDER BY su.nombre), '{}') FROM proveedor_clientes pc2
        JOIN sucursales su ON su.id = pc2.sucursal_id
        WHERE pc2.cliente_id = c.id AND pc2.proveedor_id = sqlc.narg('proveedor_id')
          AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc2.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])))::text[] AS sucursales
FROM clientes c
LEFT JOIN LATERAL (
    SELECT pc.origen, pc.creado_en FROM proveedor_clientes pc
    WHERE pc.cliente_id = c.id AND pc.proveedor_id = sqlc.narg('proveedor_id')
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
    ORDER BY pc.creado_en LIMIT 1
) pc ON true
WHERE c.id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.creado_en IS NOT NULL);

-- name: SubpedidosDeCliente :many
SELECT pp.id, pp.pedido_id, pp.estado, pp.creado_en, pr.nombre AS proveedor_nombre, su.nombre AS sucursal_nombre,
       (SELECT count(*) FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id) AS productos,
       (SELECT coalesce(sum(coalesce(d.precio_acordado, d.precio_estandar) * d.cantidad), 0)
          FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id)::bigint AS total_sin_iva
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN proveedores pr ON pr.id = pp.proveedor_id
JOIN sucursales su ON su.id = pp.sucursal_id
WHERE p.cliente_id = @cliente_id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY pp.creado_en DESC, pp.id DESC
LIMIT 50;

-- Una ferretería que ya existe (por NIT o por teléfono del negocio): se vincula
-- en lugar de crear un duplicado.
-- name: BuscarClienteExistente :one
SELECT id FROM clientes
WHERE (sqlc.narg('nit')::text IS NOT NULL AND nit = sqlc.narg('nit')) OR telefono = @telefono
ORDER BY (nit IS NOT DISTINCT FROM sqlc.narg('nit')) DESC, id
LIMIT 1;

-- name: ExigirCambioPassword :exec
UPDATE usuarios SET debe_cambiar_password = true WHERE id = @id;

-- name: ActualizarCliente :exec
UPDATE clientes
SET razon_social = @razon_social, nit = @nit, ciudad = @ciudad, direccion = @direccion,
    telefono = @telefono, email = @email, actualizado_en = now()
WHERE id = @id;
