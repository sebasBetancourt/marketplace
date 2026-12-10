-- Clientes de cada distribuidora y suspensión de distribuidoras. (Los índices
-- de la bandeja de pedidos y de "Mis pedidos" ya vienen de 00001.)

-- +goose Up

-- "Mis clientes" de una distribuidora: las ferreterías que le enviaron un
-- pedido (se agregan solas) y las que ella registró a mano. La tabla clientes
-- es global (una ferretería es la misma para todas las distribuidoras); esta
-- relación decide quién ve a quién.
CREATE TYPE origen_cliente AS ENUM ('pedido', 'manual');

CREATE TABLE proveedor_clientes (
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    cliente_id   bigint NOT NULL REFERENCES clientes (id),
    origen       origen_cliente NOT NULL,
    creado_por   bigint REFERENCES usuarios (id),  -- NULL = lo agregó el sistema (por un pedido)
    creado_en    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (proveedor_id, cliente_id)
);

CREATE INDEX proveedor_clientes_cliente_idx ON proveedor_clientes (cliente_id);

-- Los pedidos que ya existan cuentan como clientes de su distribuidora.
INSERT INTO proveedor_clientes (proveedor_id, cliente_id, origen, creado_en)
SELECT pp.proveedor_id, p.cliente_id, 'pedido', min(pp.creado_en)
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
GROUP BY pp.proveedor_id, p.cliente_id;

-- Suspensión de una distribuidora: cuándo, quién y por qué.
ALTER TABLE proveedores
    ADD COLUMN suspendido_en     timestamptz,
    ADD COLUMN suspendido_por    bigint REFERENCES usuarios (id),
    ADD COLUMN motivo_suspension text;

UPDATE proveedores SET suspendido_en = actualizado_en WHERE estado = 'suspendido';

ALTER TABLE proveedores
    ADD CONSTRAINT proveedores_suspension_completa CHECK (
        (estado = 'suspendido') = (suspendido_en IS NOT NULL)
    );

-- +goose Down

ALTER TABLE proveedores
    DROP CONSTRAINT proveedores_suspension_completa,
    DROP COLUMN motivo_suspension,
    DROP COLUMN suspendido_por,
    DROP COLUMN suspendido_en;

DROP TABLE proveedor_clientes;
DROP TYPE origen_cliente;
