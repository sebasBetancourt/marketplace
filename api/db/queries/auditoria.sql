-- name: RegistrarAuditoria :exec
INSERT INTO auditoria (usuario_id, proveedor_id, accion, entidad, entidad_id, identificador, ip, user_agent, datos)
VALUES (@usuario_id, @proveedor_id, @accion, @entidad, @entidad_id, @identificador, @ip, @user_agent, @datos);

-- Las acciones más viejas primero: si hay `limite` dentro de la ventana, la
-- primera dice cuándo se libera un cupo.
-- name: AccionesRecientesPorIP :many
SELECT creado_en
FROM auditoria
WHERE accion = @accion AND ip = @ip AND creado_en > @desde
ORDER BY creado_en ASC
LIMIT @limite;
