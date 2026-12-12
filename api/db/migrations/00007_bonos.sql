-- Bonos y billetera por distribuidora (docs/bonos.md).
--
-- reglas_bono         qué compra gana bono (lo define cada distribuidora).
-- bonos               cada bono ganado (lote): cuánto queda y cuándo vence.
-- bono_usos           qué lotes se usaron en qué subpedido (para poder devolverlos).
-- movimientos_billetera  historial de solo inserción; cada fila es el cambio en el saldo disponible.
--
-- El saldo disponible de una ferretería con una distribuidora es la suma de
-- bonos.monto_disponible no vencidos. Nunca se escribe un saldo a mano.

-- +goose Up

CREATE TYPE alcance_bono AS ENUM ('producto', 'categoria', 'catalogo');

CREATE TABLE reglas_bono (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id    bigint NOT NULL REFERENCES proveedores (id),
    nombre          text NOT NULL,
    alcance         alcance_bono NOT NULL,
    producto_id     bigint REFERENCES productos (id),
    categoria_id    bigint REFERENCES categorias (id),
    -- Unidades mínimas de un mismo producto en la línea del pedido.
    cantidad_minima integer NOT NULL CHECK (cantidad_minima BETWEEN 1 AND 100000),
    -- Puntos básicos: 1500 = 15 %. Entero para no usar decimales con dinero.
    porcentaje_bp   integer NOT NULL CHECK (porcentaje_bp BETWEEN 1 AND 10000),
    vigente_desde   date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Bogota')::date,
    vigente_hasta   date,
    -- Días que dura el bono ganado. NULL = no vence.
    vence_dias      integer CHECK (vence_dias IS NULL OR vence_dias BETWEEN 1 AND 3650),
    activa          boolean NOT NULL DEFAULT true,
    creado_por      bigint NOT NULL REFERENCES usuarios (id),
    creado_en       timestamptz NOT NULL DEFAULT now(),
    actualizado_en  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT reglas_bono_alcance CHECK (
        (alcance = 'producto'  AND producto_id IS NOT NULL AND categoria_id IS NULL) OR
        (alcance = 'categoria' AND categoria_id IS NOT NULL AND producto_id IS NULL) OR
        (alcance = 'catalogo'  AND producto_id IS NULL AND categoria_id IS NULL)
    ),
    CONSTRAINT reglas_bono_vigencia CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde)
);

CREATE INDEX reglas_bono_proveedor_idx ON reglas_bono (proveedor_id, activa);
CREATE INDEX reglas_bono_producto_idx ON reglas_bono (producto_id) WHERE producto_id IS NOT NULL;
CREATE INDEX reglas_bono_categoria_idx ON reglas_bono (categoria_id) WHERE categoria_id IS NOT NULL;

-- Cada bono ganado. Un subpedido entregado genera uno por regla; un ajuste
-- manual positivo genera uno sin subpedido ni regla.
CREATE TABLE bonos (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id        bigint NOT NULL REFERENCES proveedores (id),
    cliente_id          bigint NOT NULL REFERENCES clientes (id),
    pedido_proveedor_id bigint REFERENCES pedidos_proveedor (id),
    regla_bono_id       bigint REFERENCES reglas_bono (id),
    monto_inicial       bigint NOT NULL CHECK (monto_inicial > 0),
    monto_disponible    bigint NOT NULL CHECK (monto_disponible >= 0),
    vence_en            timestamptz,  -- NULL = no vence
    creado_en           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bonos_disponible_menor CHECK (monto_disponible <= monto_inicial),
    -- Entregar dos veces el mismo subpedido no duplica el bono.
    CONSTRAINT bonos_subpedido_regla UNIQUE (pedido_proveedor_id, regla_bono_id)
);

-- Para gastar primero lo que vence antes.
CREATE INDEX bonos_billetera_idx ON bonos (proveedor_id, cliente_id, vence_en NULLS LAST)
    WHERE monto_disponible > 0;

-- Qué lotes se usaron en cada subpedido. Al cancelar o rechazar se devuelven.
CREATE TABLE bono_usos (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_proveedor_id bigint NOT NULL REFERENCES pedidos_proveedor (id),
    bono_id             bigint NOT NULL REFERENCES bonos (id),
    monto               bigint NOT NULL CHECK (monto > 0),
    -- Parte devuelta a la billetera (cancelado, rechazado o sobrante al confirmar).
    devuelto            bigint NOT NULL DEFAULT 0 CHECK (devuelto >= 0),
    creado_en           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bono_usos_devuelto_menor CHECK (devuelto <= monto)
);

CREATE INDEX bono_usos_subpedido_idx ON bono_usos (pedido_proveedor_id);

-- Historial de la billetera. monto = cambio en el saldo disponible:
--   abono +, uso -, devolucion +, vencimiento -, ajuste +/-.
CREATE TYPE tipo_movimiento_billetera AS ENUM ('abono', 'uso', 'devolucion', 'vencimiento', 'ajuste');

CREATE TABLE movimientos_billetera (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id        bigint NOT NULL REFERENCES proveedores (id),
    cliente_id          bigint NOT NULL REFERENCES clientes (id),
    tipo                tipo_movimiento_billetera NOT NULL,
    monto               bigint NOT NULL CHECK (monto <> 0),
    bono_id             bigint REFERENCES bonos (id),
    pedido_proveedor_id bigint REFERENCES pedidos_proveedor (id),
    usuario_id          bigint REFERENCES usuarios (id),  -- NULL = lo hizo el sistema
    nota                text,
    creado_en           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX movimientos_billetera_cliente_idx ON movimientos_billetera (proveedor_id, cliente_id, creado_en DESC);

-- El historial no se edita ni se borra.
-- +goose StatementBegin
CREATE FUNCTION movimientos_billetera_inmutable() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'movimientos_billetera es de solo inserción';
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER movimientos_billetera_sin_cambios
    BEFORE UPDATE OR DELETE ON movimientos_billetera
    FOR EACH ROW EXECUTE FUNCTION movimientos_billetera_inmutable();

-- La regla se congela al enviar el pedido: el porcentaje que vio la ferretería es el que recibe.
ALTER TABLE detalle_pedido
    ADD COLUMN bono_regla_id bigint REFERENCES reglas_bono (id),
    ADD COLUMN bono_bp integer CHECK (bono_bp IS NULL OR bono_bp BETWEEN 1 AND 10000);

ALTER TABLE pedidos_proveedor
    -- Saldo de la billetera que la ferretería eligió usar al enviar (queda separado).
    ADD COLUMN bono_usado bigint NOT NULL DEFAULT 0 CHECK (bono_usado >= 0),
    -- Descuento aplicado al confirmar (no supera el total del subpedido).
    ADD COLUMN bono_aplicado bigint CHECK (bono_aplicado IS NULL OR bono_aplicado >= 0),
    -- Bono ganado al entregar.
    ADD COLUMN bono_ganado bigint CHECK (bono_ganado IS NULL OR bono_ganado >= 0);

-- +goose Down

ALTER TABLE pedidos_proveedor
    DROP COLUMN bono_ganado,
    DROP COLUMN bono_aplicado,
    DROP COLUMN bono_usado;

ALTER TABLE detalle_pedido
    DROP COLUMN bono_bp,
    DROP COLUMN bono_regla_id;

DROP TABLE movimientos_billetera;
DROP FUNCTION movimientos_billetera_inmutable();
DROP TYPE tipo_movimiento_billetera;
DROP TABLE bono_usos;
DROP TABLE bonos;
DROP TABLE reglas_bono;
DROP TYPE alcance_bono;
