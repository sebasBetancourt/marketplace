-- Cartera (docs/plan-fase3-cartera.md). El saldo de una cuenta es su total más
-- la suma de sus movimientos: nunca se guarda.

-- Lo que se sugiere al confirmar: la condición del cliente en la sucursal
-- (contado si no hay vínculo o no tiene condición) y el plazo por defecto.
-- name: CondicionDeVenta :one
SELECT coalesce(pc.forma_pago, 'contado')::text AS forma_pago, pc.plazo_dias, pc.cupo, su.plazo_credito_defecto
FROM sucursales su
LEFT JOIN proveedor_clientes pc ON pc.sucursal_id = su.id AND pc.cliente_id = @cliente_id
WHERE su.id = @sucursal_id;

-- Cupo usado: saldo de las cuentas no anuladas del cliente en la sucursal
-- (incluye las que están por entregar).
-- name: CupoUsado :one
SELECT coalesce(sum(c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0)), 0)::bigint
FROM cuentas_por_cobrar c
WHERE c.sucursal_id = @sucursal_id AND c.cliente_id = @cliente_id AND c.anulada_en IS NULL;

-- name: CrearCuentaPedido :one
INSERT INTO cuentas_por_cobrar (proveedor_id, sucursal_id, cliente_id, origen, pedido_proveedor_id, fecha, plazo_dias,
                                entregado_en, vence_en, subtotal, descuento, iva, total, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, 'pedido', @pedido_proveedor_id, @fecha, @plazo_dias,
        sqlc.narg('entregado_en')::date, sqlc.narg('entregado_en')::date + sqlc.arg('plazo_dias')::integer,
        @subtotal, @descuento, @iva, @total, @creado_por)
RETURNING id;

-- Al entregar: el plazo empieza a correr (D5).
-- name: FijarEntregaCuenta :exec
UPDATE cuentas_por_cobrar
SET entregado_en = sqlc.arg('fecha')::date, vence_en = sqlc.arg('fecha')::date + plazo_dias
WHERE pedido_proveedor_id = @pedido_proveedor_id AND entregado_en IS NULL;

-- name: CuentaDeSubpedido :one
SELECT c.id, c.fecha, c.plazo_dias, c.entregado_en, c.vence_en, c.anulada_en, c.subtotal, c.descuento, c.iva, c.total,
       (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0))::bigint AS saldo
FROM cuentas_por_cobrar c
WHERE c.pedido_proveedor_id = @pedido_proveedor_id;

-- name: FijarFormaPagoSubpedido :exec
UPDATE pedidos_proveedor SET forma_pago = @forma_pago, actualizado_en = now() WHERE id = @id;

-- Líneas para calcular los totales (con el precio acordado o, si no, el estándar).
-- name: LineasParaTotales :many
SELECT coalesce(d.precio_acordado, d.precio_estandar) AS precio, d.cantidad, d.iva_pct
FROM detalle_pedido d
WHERE d.pedido_proveedor_id = @pedido_proveedor_id
ORDER BY d.id;

-- Fecha (en Colombia) en que el subpedido pasó a un estado, para los pedidos
-- confirmados o entregados antes de la fase 3 (D12).
-- name: FechaEstadoSubpedido :one
SELECT (max(e.creado_en) AT TIME ZONE 'America/Bogota')::date
FROM pedido_eventos e
WHERE e.pedido_proveedor_id = @pedido_proveedor_id AND e.estado_nuevo = @estado;
