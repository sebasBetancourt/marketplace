-- Gestión de usuarios: reset de contraseña por un administrador.
-- Diseño en docs/auth.md (sección Usuarios y roles).

-- +goose Up

-- true después de que un administrador resetea la contraseña. Mientras esté
-- en true, la API solo deja ver /auth/me, cambiar la contraseña y cerrar sesión.
ALTER TABLE usuarios ADD COLUMN debe_cambiar_password boolean NOT NULL DEFAULT false;

-- +goose Down

ALTER TABLE usuarios DROP COLUMN debe_cambiar_password;
