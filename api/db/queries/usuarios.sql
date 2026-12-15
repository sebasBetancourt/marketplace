-- Filtros opcionales: un NULL no filtra. roles limita a esos roles (el
-- proveedor solo ve proveedor y operador_pedidos de su distribuidora).
-- name: ListarUsuarios :many
SELECT usuarios.id, usuarios.nombre, usuarios.email, usuarios.telefono, usuarios.rol, usuarios.proveedor_id,
       usuarios.cliente_id, usuarios.activo, (usuarios.totp_activado_en IS NOT NULL)::boolean AS dos_pasos,
       usuarios.debe_cambiar_password, usuarios.ultimo_acceso_en, usuarios.creado_en,
       usuarios.perfil_id, pf.nombre AS perfil_nombre,
       (SELECT coalesce(array_agg(us.sucursal_id ORDER BY us.sucursal_id), '{}')
        FROM usuario_sucursales us WHERE us.usuario_id = usuarios.id)::bigint[] AS sucursales
FROM usuarios
LEFT JOIN perfiles_permiso pf ON pf.id = usuarios.perfil_id
WHERE usuarios.rol::text = ANY(@roles::text[])
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR usuarios.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('activo')::boolean IS NULL OR usuarios.activo = sqlc.narg('activo'))
  AND (sqlc.narg('busqueda')::text IS NULL
       OR usuarios.nombre ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR usuarios.email ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR usuarios.telefono LIKE '%' || sqlc.narg('busqueda') || '%')
ORDER BY usuarios.nombre, usuarios.id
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
SELECT usuarios.id, usuarios.nombre, usuarios.email, usuarios.telefono, usuarios.rol, usuarios.proveedor_id,
       usuarios.cliente_id, usuarios.activo, (usuarios.totp_activado_en IS NOT NULL)::boolean AS dos_pasos,
       usuarios.debe_cambiar_password, usuarios.ultimo_acceso_en, usuarios.creado_en,
       usuarios.perfil_id, pf.nombre AS perfil_nombre,
       (SELECT coalesce(array_agg(us.sucursal_id ORDER BY us.sucursal_id), '{}')
        FROM usuario_sucursales us WHERE us.usuario_id = usuarios.id)::bigint[] AS sucursales
FROM usuarios
LEFT JOIN perfiles_permiso pf ON pf.id = usuarios.perfil_id
WHERE usuarios.id = @id;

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

-- ---------------------------------------------------------------------------
-- Perfiles de permisos y sucursales del equipo
-- ---------------------------------------------------------------------------

-- name: ListarPerfiles :many
SELECT pp.id, pp.nombre, pp.permisos, pp.creado_en, pp.actualizado_en,
       (SELECT count(*) FROM usuarios u WHERE u.perfil_id = pp.id) AS usuarios
FROM perfiles_permiso pp
WHERE pp.proveedor_id = @proveedor_id
ORDER BY pp.nombre;

-- name: ObtenerPerfil :one
SELECT pp.id, pp.nombre, pp.permisos, pp.creado_en, pp.actualizado_en,
       (SELECT count(*) FROM usuarios u WHERE u.perfil_id = pp.id) AS usuarios
FROM perfiles_permiso pp
WHERE pp.id = @id AND pp.proveedor_id = @proveedor_id;

-- name: CrearPerfil :one
INSERT INTO perfiles_permiso (proveedor_id, nombre, permisos)
VALUES (@proveedor_id, @nombre, @permisos::text[])
RETURNING id;

-- name: ActualizarPerfil :execrows
UPDATE perfiles_permiso SET nombre = @nombre, permisos = @permisos::text[], actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- name: AsignarPerfilUsuario :exec
UPDATE usuarios SET perfil_id = sqlc.narg('perfil_id'), actualizado_en = now() WHERE id = @id;

-- name: QuitarSucursalesUsuario :exec
DELETE FROM usuario_sucursales WHERE usuario_id = @usuario_id;

-- name: AgregarSucursalesUsuario :exec
INSERT INTO usuario_sucursales (usuario_id, sucursal_id)
SELECT @usuario_id, unnest(@sucursal_ids::bigint[]);

-- Cuántas de esas sucursales son de la cuenta (para validar antes de asignar).
-- name: ContarSucursalesDeProveedor :one
SELECT count(*) FROM sucursales WHERE proveedor_id = @proveedor_id AND id = ANY(@ids::bigint[]);
