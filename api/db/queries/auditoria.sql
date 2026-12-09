-- name: RegistrarAuditoria :exec
INSERT INTO auditoria (usuario_id, proveedor_id, accion, entidad, entidad_id, identificador, ip, user_agent, datos)
VALUES (@usuario_id, @proveedor_id, @accion, @entidad, @entidad_id, @identificador, @ip, @user_agent, @datos);
