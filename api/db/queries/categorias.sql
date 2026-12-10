-- Todas las categorías (también las inactivas) con cuántos productos tienen.
-- name: ListarCategoriasAdmin :many
SELECT c.id, c.nombre, c.slug, c.padre_id, c.activa, c.orden, count(p.id) AS productos
FROM categorias c
LEFT JOIN productos p ON p.categoria_id = c.id
GROUP BY c.id
ORDER BY c.orden, c.nombre;

-- name: ObtenerCategoria :one
SELECT id, nombre, slug, padre_id, activa, orden
FROM categorias
WHERE id = @id;

-- name: CrearCategoria :one
INSERT INTO categorias (nombre, slug, padre_id)
VALUES (@nombre, @slug, @padre_id)
RETURNING id;

-- El slug no cambia al renombrar: es la URL pública de la categoría.
-- name: ActualizarCategoria :exec
UPDATE categorias
SET nombre = @nombre, padre_id = @padre_id, activa = @activa
WHERE id = @id;

-- name: ExisteSlugCategoria :one
SELECT EXISTS (SELECT 1 FROM categorias WHERE slug = @slug);

-- name: ContarSubcategorias :one
SELECT count(*) FROM categorias WHERE padre_id = @id;
