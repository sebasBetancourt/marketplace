-- Índice para limitar registros por IP consultando la auditoría.

-- +goose Up

CREATE INDEX auditoria_ip_accion_idx ON auditoria (ip, accion, creado_en DESC) WHERE ip IS NOT NULL;

-- +goose Down

DROP INDEX auditoria_ip_accion_idx;
