-- Auth: sesiones con canal, inactividad y revocación; 2FA con TOTP; bloqueo por
-- intentos fallidos; auditoría; bloqueo de productos por el superadmin.
-- Diseño en docs/auth.md.

-- +goose Up

CREATE TYPE canal_sesion AS ENUM ('dashboard', 'tienda');

-- ---------------------------------------------------------------------------
-- Sesiones ("la tarjeta")
-- ---------------------------------------------------------------------------

ALTER TABLE sesiones
    ADD COLUMN canal canal_sesion NOT NULL DEFAULT 'tienda',
    -- La sesión queda a medias hasta que el usuario con 2FA ingresa el código.
    -- Mientras tanto solo sirve para POST /auth/2fa y vence en minutos.
    ADD COLUMN pendiente_2fa boolean NOT NULL DEFAULT false,
    ADD COLUMN ultimo_uso_en timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN revocada_en timestamptz,
    ADD COLUMN revocada_por bigint REFERENCES usuarios (id),
    ADD COLUMN motivo_revocacion text;

ALTER TABLE sesiones ALTER COLUMN canal DROP DEFAULT;

CREATE INDEX sesiones_activas_idx ON sesiones (usuario_id) WHERE revocada_en IS NULL;

-- ---------------------------------------------------------------------------
-- 2FA con TOTP (Google Authenticator, Authy...)
-- ---------------------------------------------------------------------------

ALTER TABLE usuarios
    -- Secreto cifrado con AES-256-GCM (AUTH_ENCRYPTION_KEY). Nunca en claro.
    ADD COLUMN totp_secreto_cifrado bytea,
    -- NULL = 2FA apagado (o configurado pero sin confirmar).
    ADD COLUMN totp_activado_en timestamptz,
    -- Último paso de 30 s aceptado: impide reutilizar el mismo código.
    ADD COLUMN totp_ultimo_paso bigint,
    ADD CONSTRAINT usuarios_totp_activo_con_secreto CHECK (
        totp_activado_en IS NULL OR totp_secreto_cifrado IS NOT NULL
    );

-- ---------------------------------------------------------------------------
-- Intentos de login: 5 fallos en 15 min bloquean la cuenta 15 min
-- ---------------------------------------------------------------------------

-- Tabla de trabajo para el bloqueo; se puede purgar. El historial permanente
-- está en auditoria.
CREATE TABLE intentos_login (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    identificador text NOT NULL,  -- email en minúsculas o celular en E.164, tal como se buscó
    ip            inet,
    exitoso       boolean NOT NULL,
    creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX intentos_login_identificador_idx ON intentos_login (identificador, creado_en DESC);
CREATE INDEX intentos_login_ip_idx ON intentos_login (ip, creado_en DESC);

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------

-- Registro inmutable de lo que pasa en la plataforma. Solo INSERT.
CREATE TABLE auditoria (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario_id    bigint REFERENCES usuarios (id),  -- NULL = anónimo o sistema
    proveedor_id  bigint REFERENCES proveedores (id),
    accion        text NOT NULL,   -- login, login_fallido, logout, sesion_revocada, producto_bloqueado...
    entidad       text,            -- usuario, sesion, producto, pedido...
    entidad_id    bigint,
    identificador text,            -- lo que se escribió en el login, si aplica
    ip            inet,
    user_agent    text,
    datos         jsonb NOT NULL DEFAULT '{}',
    creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auditoria_usuario_idx ON auditoria (usuario_id, creado_en DESC);
CREATE INDEX auditoria_proveedor_idx ON auditoria (proveedor_id, creado_en DESC) WHERE proveedor_id IS NOT NULL;
CREATE INDEX auditoria_entidad_idx ON auditoria (entidad, entidad_id) WHERE entidad IS NOT NULL;
CREATE INDEX auditoria_fecha_idx ON auditoria (creado_en DESC);

-- La auditoría no se edita ni se borra, ni siquiera desde la aplicación.
-- +goose StatementBegin
CREATE FUNCTION auditoria_inmutable() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'auditoria es de solo inserción';
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER auditoria_sin_cambios
    BEFORE UPDATE OR DELETE ON auditoria
    FOR EACH ROW EXECUTE FUNCTION auditoria_inmutable();

-- ---------------------------------------------------------------------------
-- Publicación libre de proveedores y bloqueo de productos por el superadmin
-- ---------------------------------------------------------------------------

-- Los proveedores publican sin aprobación previa; el superadmin puede suspender.
ALTER TABLE proveedores ALTER COLUMN estado SET DEFAULT 'verificado';

-- activo lo maneja el proveedor; bloqueado_en lo maneja el superadmin y el
-- proveedor no lo puede quitar. Un producto se ve en la tienda solo si está
-- activo, no bloqueado y su proveedor no está suspendido.
ALTER TABLE productos
    ADD COLUMN bloqueado_en timestamptz,
    ADD COLUMN bloqueado_por bigint REFERENCES usuarios (id),
    ADD COLUMN motivo_bloqueo text,
    ADD CONSTRAINT productos_bloqueo_completo CHECK (
        (bloqueado_en IS NULL AND bloqueado_por IS NULL) OR
        (bloqueado_en IS NOT NULL AND bloqueado_por IS NOT NULL)
    );

-- +goose Down

ALTER TABLE productos
    DROP CONSTRAINT productos_bloqueo_completo,
    DROP COLUMN motivo_bloqueo,
    DROP COLUMN bloqueado_por,
    DROP COLUMN bloqueado_en;

ALTER TABLE proveedores ALTER COLUMN estado SET DEFAULT 'pendiente';

DROP TRIGGER auditoria_sin_cambios ON auditoria;
DROP FUNCTION auditoria_inmutable();
DROP TABLE auditoria;
DROP TABLE intentos_login;

ALTER TABLE usuarios
    DROP CONSTRAINT usuarios_totp_activo_con_secreto,
    DROP COLUMN totp_ultimo_paso,
    DROP COLUMN totp_activado_en,
    DROP COLUMN totp_secreto_cifrado;

DROP INDEX sesiones_activas_idx;

ALTER TABLE sesiones
    DROP COLUMN motivo_revocacion,
    DROP COLUMN revocada_por,
    DROP COLUMN revocada_en,
    DROP COLUMN ultimo_uso_en,
    DROP COLUMN pendiente_2fa,
    DROP COLUMN canal;

DROP TYPE canal_sesion;
