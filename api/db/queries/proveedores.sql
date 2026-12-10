-- name: CrearProveedor :one
INSERT INTO proveedores (nombre, slug, nit, ciudad, direccion, whatsapp, email)
VALUES (@nombre, @slug, @nit, @ciudad, @direccion, @whatsapp, @email)
RETURNING id;

-- name: ExisteSlugProveedor :one
SELECT EXISTS (SELECT 1 FROM proveedores WHERE slug = @slug);
