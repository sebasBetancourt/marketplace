-- name: CrearCliente :one
INSERT INTO clientes (razon_social, nit, ciudad, direccion, telefono, email, acepta_datos_en)
VALUES (@razon_social, @nit, @ciudad, @direccion, @telefono, @email, @acepta_datos_en)
RETURNING id;
