-- Marca si la regla de bono de cada línea se congeló al enviar el pedido.
-- Los subpedidos enviados antes de que existiera el congelamiento quedan en
-- false: al entregarse se evalúan con las reglas vigentes en la fecha del
-- pedido (docs/bonos.md).

-- +goose Up

ALTER TABLE pedidos_proveedor ADD COLUMN bono_evaluado boolean NOT NULL DEFAULT false;

-- +goose Down

ALTER TABLE pedidos_proveedor DROP COLUMN bono_evaluado;
