-- Filtros opcionales: un NULL no filtra. roles limita a esos roles (el
-- proveedor solo ve proveedor y operador_pedidos de su distribuidora).
-- name: ListarUsuarios :many
SELECT id, nombre, email, telefono, rol, proveedor_id, cliente_id, activo,
       (totp_activado_en IS NOT NULL)::boolean AS dos_pasos, debe_cambiar_password,
       ultimo_acceso_en, creado_en
FROM usuarios
WHERE rol::text = ANY(@roles::text[])
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('activo')::boolean IS NULL OR activo = sqlc.narg('activo'))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR email ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR telefono LIKE '%' || sqlc.narg('busqueda') || '%')
ORDER BY nombre, id
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarUsuarios :one
SELECT count(*)
FROM usuarios
WHERE rol::text = ANY(@roles::text[])
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('activo')::boolean IS NULL OR activo = sqlc.narg('activo'))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR email ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR telefono LIKE '%' || sqlc.narg('busqueda') || '%');

-- name: ObtenerUsuarioDetalle :one
SELECT id, nombre, email, telefono, rol, proveedor_id, cliente_id, activo,
       (totp_activado_en IS NOT NULL)::boolean AS dos_pasos, debe_cambiar_password,
       ultimo_acceso_en, creado_en
FROM usuarios
WHERE id = @id;

-- name: ActualizarDatosUsuario :exec
UPDATE usuarios
SET nombre = @nombre, email = @email, telefono = @telefono, actualizado_en = now()
WHERE id = @id;

-- name: CambiarRolUsuario :exec
UPDATE usuarios
SET rol = @rol, proveedor_id = @proveedor_id, cliente_id = @cliente_id, actualizado_en = now()
WHERE id = @id;

-- name: CambiarActivoUsuario :exec
UPDATE usuarios SET activo = @activo, actualizado_en = now() WHERE id = @id;

-- name: ResetearPassword :exec
UPDATE usuarios
SET password_hash = @password_hash, debe_cambiar_password = true, actualizado_en = now()
WHERE id = @id;

-- Para no dejar la plataforma sin nadie que la administre. FOR UPDATE bloquea
-- las filas hasta el fin de la transacción: dos administradores no pueden
-- quitarse el rol al mismo tiempo y dejar la plataforma sin superadmin.
-- name: BloquearSuperadminsActivos :many
SELECT id FROM usuarios WHERE rol = 'superadmin' AND activo FOR UPDATE;
