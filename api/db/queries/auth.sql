-- name: BuscarUsuarioPorEmail :one
SELECT id, nombre, email, telefono, password_hash, rol, proveedor_id, cliente_id, activo, totp_activado_en,
       debe_cambiar_password
FROM usuarios
WHERE lower(email) = lower(@email);

-- name: BuscarUsuarioPorTelefono :one
SELECT id, nombre, email, telefono, password_hash, rol, proveedor_id, cliente_id, activo, totp_activado_en,
       debe_cambiar_password
FROM usuarios
WHERE telefono = @telefono;

-- name: ObtenerUsuario :one
SELECT id, nombre, email, telefono, password_hash, rol, proveedor_id, cliente_id, activo, totp_activado_en,
       debe_cambiar_password
FROM usuarios
WHERE id = @id;

-- name: CrearUsuario :one
INSERT INTO usuarios (nombre, email, telefono, password_hash, rol, proveedor_id, cliente_id)
VALUES (@nombre, @email, @telefono, @password_hash, @rol, @proveedor_id, @cliente_id)
RETURNING id;

-- name: RegistrarUltimoAcceso :exec
UPDATE usuarios SET ultimo_acceso_en = now() WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Intentos de login
-- ---------------------------------------------------------------------------

-- name: RegistrarIntentoLogin :exec
INSERT INTO intentos_login (identificador, ip, exitoso)
VALUES (@identificador, @ip, @exitoso);

-- Fallos recientes de un identificador desde su último login exitoso.
-- name: FallosRecientesPorIdentificador :many
SELECT f.creado_en
FROM intentos_login f
WHERE f.identificador = @identificador::text
  AND NOT f.exitoso
  AND f.creado_en > @desde::timestamptz
  AND f.creado_en > coalesce(
      (SELECT max(e.creado_en) FROM intentos_login e WHERE e.identificador = @identificador::text AND e.exitoso),
      '-infinity'::timestamptz)
ORDER BY f.creado_en DESC
LIMIT @limite;

-- name: FallosRecientesPorIP :many
SELECT creado_en
FROM intentos_login
WHERE ip = @ip
  AND NOT exitoso
  AND creado_en > @desde
ORDER BY creado_en DESC
LIMIT @limite;

-- ---------------------------------------------------------------------------
-- Sesiones
-- ---------------------------------------------------------------------------

-- name: CrearSesion :one
INSERT INTO sesiones (usuario_id, token_hash, canal, pendiente_2fa, ip, user_agent, expira_en)
VALUES (@usuario_id, @token_hash, @canal, @pendiente_2fa, @ip, @user_agent, @expira_en)
RETURNING id;

-- name: BuscarSesionPorToken :one
SELECT s.id, s.usuario_id, s.canal, s.pendiente_2fa, s.expira_en, s.ultimo_uso_en, s.revocada_en,
       u.nombre, u.rol, u.proveedor_id, u.cliente_id, u.activo, u.debe_cambiar_password,
       -- Perfil del miembro del equipo (solo si es de su misma cuenta) y sus sucursales.
       (pp.id IS NOT NULL)::boolean AS tiene_perfil,
       coalesce(pp.permisos, '{}')::text[] AS perfil_permisos,
       (SELECT coalesce(array_agg(us.sucursal_id ORDER BY us.sucursal_id), '{}')
        FROM usuario_sucursales us WHERE us.usuario_id = u.id)::bigint[] AS sucursales
FROM sesiones s
JOIN usuarios u ON u.id = s.usuario_id
LEFT JOIN perfiles_permiso pp ON pp.id = u.perfil_id AND pp.proveedor_id = u.proveedor_id
WHERE s.token_hash = @token_hash;

-- name: TocarSesion :exec
UPDATE sesiones SET ultimo_uso_en = now() WHERE id = @id;

-- Al completar el 2FA la tarjeta se cambia por una nueva (rotación).
-- name: CompletarSesion2FA :execrows
UPDATE sesiones
SET token_hash = @token_hash, pendiente_2fa = false, expira_en = @expira_en, ultimo_uso_en = now()
WHERE id = @id AND pendiente_2fa AND revocada_en IS NULL;

-- name: RevocarSesion :execrows
UPDATE sesiones
SET revocada_en = now(), revocada_por = @revocada_por, motivo_revocacion = @motivo
WHERE id = @id AND usuario_id = @usuario_id AND revocada_en IS NULL;

-- name: RevocarSesionesUsuario :execrows
UPDATE sesiones
SET revocada_en = now(), revocada_por = @revocada_por, motivo_revocacion = @motivo
WHERE usuario_id = @usuario_id
  AND revocada_en IS NULL
  AND (sqlc.narg('excepto_id')::bigint IS NULL OR id <> sqlc.narg('excepto_id')::bigint);

-- name: ListarSesionesVigentes :many
SELECT id, canal, ip, user_agent, creado_en, ultimo_uso_en, expira_en
FROM sesiones
WHERE usuario_id = @usuario_id
  AND revocada_en IS NULL
  AND NOT pendiente_2fa
  AND expira_en > now()
ORDER BY ultimo_uso_en DESC;

-- ---------------------------------------------------------------------------
-- 2FA (TOTP)
-- ---------------------------------------------------------------------------

-- name: ObtenerTOTP :one
SELECT totp_secreto_cifrado, totp_activado_en, totp_ultimo_paso
FROM usuarios
WHERE id = @id;

-- Guarda un secreto nuevo sin activarlo. No pisa un 2FA ya activo.
-- name: GuardarSecretoTOTP :execrows
UPDATE usuarios
SET totp_secreto_cifrado = @secreto_cifrado, totp_activado_en = NULL, totp_ultimo_paso = NULL
WHERE id = @id AND totp_activado_en IS NULL;

-- name: ActivarTOTP :execrows
UPDATE usuarios
SET totp_activado_en = now(), totp_ultimo_paso = @paso
WHERE id = @id AND totp_activado_en IS NULL AND totp_secreto_cifrado IS NOT NULL;

-- Acepta el código solo si su paso es posterior al último usado (anti-replay
-- atómico: dos peticiones con el mismo código no pasan las dos).
-- name: AvanzarPasoTOTP :execrows
UPDATE usuarios
SET totp_ultimo_paso = @paso
WHERE id = @id AND (totp_ultimo_paso IS NULL OR totp_ultimo_paso < @paso);

-- name: DesactivarTOTP :exec
UPDATE usuarios
SET totp_secreto_cifrado = NULL, totp_activado_en = NULL, totp_ultimo_paso = NULL
WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Contraseña
-- ---------------------------------------------------------------------------

-- name: CambiarPassword :execrows
UPDATE usuarios
SET password_hash = @password_hash, debe_cambiar_password = false, actualizado_en = now()
WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Registro con invitación (docs/plan-fase2-clientes.md, D10)
-- ---------------------------------------------------------------------------

-- name: InvitacionPorToken :one
SELECT i.id, i.cliente_id, i.vence_en, i.usada_en, i.anulada_en, c.razon_social, c.ciudad,
       EXISTS (SELECT 1 FROM usuarios u WHERE u.cliente_id = c.id) AS tiene_cuenta
FROM invitaciones_cliente i
JOIN clientes c ON c.id = i.cliente_id
WHERE i.token_hash = @token_hash
FOR UPDATE OF i;

-- name: UsarInvitacion :exec
UPDATE invitaciones_cliente SET usada_en = now(), usuario_id = @usuario_id WHERE id = @id;

-- La ferretería acepta el tratamiento de datos al crear su cuenta (Ley 1581).
-- name: AceptarDatosCliente :exec
UPDATE clientes SET acepta_datos_en = coalesce(acepta_datos_en, now()), actualizado_en = now() WHERE id = @id;
