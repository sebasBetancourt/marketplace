-- +goose Up

-- Motivos nuevos: pérdida (daño o merma) y devolución de un cliente.
ALTER TYPE motivo_movimiento_stock ADD VALUE 'perdida';
ALTER TYPE motivo_movimiento_stock ADD VALUE 'devolucion';

ALTER TABLE movimientos_stock
    ADD COLUMN costo_unitario bigint CHECK (costo_unitario IS NULL OR costo_unitario >= 0),
    ADD COLUMN stock_resultante integer NOT NULL DEFAULT 0;

ALTER TABLE productos
    ADD COLUMN stock_minimo integer NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
    ADD COLUMN costo_promedio bigint CHECK (costo_promedio IS NULL OR costo_promedio >= 0);

COMMENT ON COLUMN movimientos_stock.costo_unitario IS 'Costo de compra, solo en entradas (ingreso).';
COMMENT ON COLUMN movimientos_stock.stock_resultante IS 'Stock después del movimiento; el historial no lo recalcula.';
COMMENT ON COLUMN productos.stock_minimo IS 'Alerta de stock bajo cuando stock <= mínimo y mínimo > 0.';
COMMENT ON COLUMN productos.costo_promedio IS 'Promedio ponderado; se recalcula en cada entrada con costo.';

-- El índice (producto_id, creado_en DESC) ya existe en 00001 (movimientos_stock_producto_idx).

-- +goose Down

ALTER TABLE productos DROP COLUMN IF EXISTS stock_minimo;
ALTER TABLE productos DROP COLUMN IF EXISTS costo_promedio;
ALTER TABLE movimientos_stock DROP COLUMN IF EXISTS costo_unitario;
ALTER TABLE movimientos_stock DROP COLUMN IF EXISTS stock_resultante;
