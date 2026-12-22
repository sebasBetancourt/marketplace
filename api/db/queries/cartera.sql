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

-- ---------------------------------------------------------------------------
-- Cuentas bancarias
-- ---------------------------------------------------------------------------

-- name: ListarCuentasBancarias :many
SELECT cb.id, cb.sucursal_id, su.nombre AS sucursal_nombre, cb.banco, cb.tipo, cb.numero, cb.titular, cb.activa
FROM cuentas_bancarias cb
LEFT JOIN sucursales su ON su.id = cb.sucursal_id
WHERE cb.proveedor_id = @proveedor_id
ORDER BY cb.activa DESC, cb.banco, cb.id;

-- name: CrearCuentaBancaria :one
INSERT INTO cuentas_bancarias (proveedor_id, sucursal_id, banco, tipo, numero, titular)
VALUES (@proveedor_id, sqlc.narg('sucursal_id'), @banco, @tipo, @numero, @titular)
RETURNING id;

-- name: EditarCuentaBancaria :execrows
UPDATE cuentas_bancarias
SET sucursal_id = sqlc.narg('sucursal_id'), banco = @banco, tipo = @tipo, numero = @numero, titular = @titular,
    activa = @activa
WHERE id = @id AND proveedor_id = @proveedor_id;

-- Una cuenta activa de la cuenta, de toda la cuenta o de esa sucursal.
-- name: CuentaBancariaUsable :one
SELECT id, banco, tipo, numero FROM cuentas_bancarias
WHERE id = @id AND proveedor_id = @proveedor_id AND activa
  AND (sucursal_id IS NULL OR sucursal_id = @sucursal_id);

-- ---------------------------------------------------------------------------
-- Escrituras de cartera
-- ---------------------------------------------------------------------------

-- Serializa las escrituras de cartera de un cliente en una sucursal (pagos,
-- anulaciones, saldo a favor) hasta el final de la transacción.
-- name: BloquearCarteraCliente :exec
SELECT pg_advisory_xact_lock(sqlc.arg('sucursal_id')::integer, sqlc.arg('cliente_id')::integer);

-- Consecutivo sin huecos: la fila queda bloqueada hasta el final de la
-- transacción; si se deshace, el número vuelve.
-- name: SiguienteConsecutivo :one
INSERT INTO consecutivos (sucursal_id, tipo, siguiente) VALUES (@sucursal_id, @tipo, 2)
ON CONFLICT (sucursal_id, tipo) DO UPDATE SET siguiente = consecutivos.siguiente + 1
RETURNING (siguiente - 1)::integer;

-- name: PrefijoRecibo :one
SELECT prefijo_recibo FROM sucursales WHERE id = @id;

-- Cuentas con saldo del cliente en la sucursal: primero la que vence antes;
-- las por entregar al final (D7).
-- name: CuentasAbiertasParaPago :many
SELECT c.id, c.vence_en, c.total,
       (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0))::bigint AS saldo
FROM cuentas_por_cobrar c
WHERE c.sucursal_id = @sucursal_id AND c.cliente_id = @cliente_id AND c.anulada_en IS NULL
  AND (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0)) > 0
ORDER BY c.vence_en NULLS LAST, c.fecha, c.id;

-- name: CrearRecibo :one
INSERT INTO recibos_caja (proveedor_id, sucursal_id, cliente_id, prefijo, numero, fecha, valor, medio,
                          cuenta_bancaria_id, referencia, notas, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, @prefijo, @numero, @fecha, @valor, @medio,
        sqlc.narg('cuenta_bancaria_id'), sqlc.narg('referencia'), sqlc.narg('notas'), @creado_por)
RETURNING id;

-- name: CrearMovimientoCartera :exec
INSERT INTO movimientos_cartera (cuenta_id, tipo, monto, recibo_id, creado_por)
VALUES (@cuenta_id, @tipo, @monto, sqlc.narg('recibo_id'), @creado_por);

-- name: CrearMovimientoSaldoFavor :exec
INSERT INTO movimientos_saldo_favor (proveedor_id, sucursal_id, cliente_id, tipo, monto, recibo_id, cuenta_id, nota, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, @tipo, @monto, sqlc.narg('recibo_id'), sqlc.narg('cuenta_id'),
        sqlc.narg('nota'), @creado_por);

-- name: SaldoAFavor :one
SELECT coalesce(sum(monto), 0)::bigint FROM movimientos_saldo_favor
WHERE sucursal_id = @sucursal_id AND cliente_id = @cliente_id;

-- name: ReciboParaAnular :one
SELECT r.id, r.proveedor_id, r.sucursal_id, r.cliente_id, r.prefijo, r.numero, r.valor, r.medio, r.cuenta_bancaria_id, r.anulado_en
FROM recibos_caja r WHERE r.id = @id;

-- name: MovimientosDeRecibo :many
SELECT id, cuenta_id, tipo, monto FROM movimientos_cartera WHERE recibo_id = @recibo_id ORDER BY id;

-- Lo que el recibo dejó como saldo a favor (excedente o anticipo), neto de reversiones.
-- name: SaldoFavorDeRecibo :one
SELECT coalesce(sum(monto), 0)::bigint FROM movimientos_saldo_favor WHERE recibo_id = @recibo_id;

-- name: AnularRecibo :exec
UPDATE recibos_caja SET anulado_en = now(), anulado_por = @usuario_id, motivo_anulacion = @motivo WHERE id = @id;

-- name: CuentaParaCambio :one
SELECT c.id, c.proveedor_id, c.sucursal_id, c.cliente_id, c.total, c.anulada_en,
       (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0))::bigint AS saldo,
       EXISTS (SELECT 1 FROM movimientos_cartera m WHERE m.cuenta_id = c.id) AS con_movimientos
FROM cuentas_por_cobrar c WHERE c.id = @id;

-- name: AnularCuenta :exec
UPDATE cuentas_por_cobrar SET anulada_en = now(), anulada_por = @usuario_id, motivo_anulacion = @motivo WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Lecturas
-- ---------------------------------------------------------------------------

-- Resumen por cliente: saldo por entregar, al día y vencido por edades (con la
-- fecha de hoy en Colombia), saldo a favor. Sin sucursal_ids: todas las de la cuenta.
-- name: ResumenCartera :many
WITH saldos AS (
    SELECT c.cliente_id, c.vence_en,
           (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0)) AS saldo
    FROM cuentas_por_cobrar c
    WHERE c.anulada_en IS NULL
      AND (sqlc.narg('proveedor_id')::bigint IS NULL OR c.proveedor_id = sqlc.narg('proveedor_id'))
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR c.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
), favor AS (
    SELECT f.cliente_id, sum(f.monto) AS saldo_favor
    FROM movimientos_saldo_favor f
    WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR f.proveedor_id = sqlc.narg('proveedor_id'))
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR f.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
    GROUP BY f.cliente_id
), por_cliente AS (
    SELECT s.cliente_id,
           sum(s.saldo) FILTER (WHERE s.vence_en IS NULL) AS por_entregar,
           sum(s.saldo) FILTER (WHERE s.vence_en >= sqlc.arg('hoy')::date) AS al_dia,
           sum(s.saldo) FILTER (WHERE sqlc.arg('hoy')::date - s.vence_en BETWEEN 1 AND 30) AS d1_30,
           sum(s.saldo) FILTER (WHERE sqlc.arg('hoy')::date - s.vence_en BETWEEN 31 AND 60) AS d31_60,
           sum(s.saldo) FILTER (WHERE sqlc.arg('hoy')::date - s.vence_en BETWEEN 61 AND 90) AS d61_90,
           sum(s.saldo) FILTER (WHERE sqlc.arg('hoy')::date - s.vence_en > 90) AS d90_mas,
           min(s.vence_en) FILTER (WHERE s.vence_en < sqlc.arg('hoy')::date)::date AS vencida_desde
    FROM saldos s WHERE s.saldo > 0
    GROUP BY s.cliente_id
)
SELECT cl.id AS cliente_id, cl.razon_social, cl.nit, cl.tipo_documento, cl.dv,
       coalesce(pc.por_entregar, 0)::bigint AS por_entregar, coalesce(pc.al_dia, 0)::bigint AS al_dia,
       coalesce(pc.d1_30, 0)::bigint AS d1_30, coalesce(pc.d31_60, 0)::bigint AS d31_60,
       coalesce(pc.d61_90, 0)::bigint AS d61_90, coalesce(pc.d90_mas, 0)::bigint AS d90_mas,
       pc.vencida_desde::date AS vencida_desde, coalesce(f.saldo_favor, 0)::bigint AS saldo_favor
FROM clientes cl
LEFT JOIN por_cliente pc ON pc.cliente_id = cl.id
LEFT JOIN favor f ON f.cliente_id = cl.id
WHERE (pc.cliente_id IS NOT NULL OR coalesce(f.saldo_favor, 0) <> 0)
  AND (sqlc.narg('busqueda')::text IS NULL
       OR cl.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR cl.nit ILIKE '%' || sqlc.narg('busqueda') || '%')
ORDER BY (coalesce(pc.d1_30, 0) + coalesce(pc.d31_60, 0) + coalesce(pc.d61_90, 0) + coalesce(pc.d90_mas, 0)) DESC,
         cl.razon_social, cl.id
LIMIT 500;

-- Recaudado (recibos no anulados) entre dos fechas.
-- name: Recaudado :one
SELECT coalesce(sum(r.valor), 0)::bigint FROM recibos_caja r
WHERE r.anulado_en IS NULL AND r.fecha BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR r.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR r.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]));

-- Estado de cuenta: las sucursales (visibles) donde el cliente tiene cuentas,
-- recibos o saldo a favor, con su cupo.
-- name: SucursalesDeEstadoCuenta :many
SELECT su.id, su.nombre, su.whatsapp, pc.cupo, coalesce(pc.forma_pago, 'contado')::text AS forma_pago, pc.plazo_dias
FROM sucursales su
LEFT JOIN proveedor_clientes pc ON pc.sucursal_id = su.id AND pc.cliente_id = @cliente_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR su.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR su.id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (EXISTS (SELECT 1 FROM cuentas_por_cobrar c WHERE c.sucursal_id = su.id AND c.cliente_id = @cliente_id)
       OR EXISTS (SELECT 1 FROM recibos_caja r WHERE r.sucursal_id = su.id AND r.cliente_id = @cliente_id)
       OR EXISTS (SELECT 1 FROM movimientos_saldo_favor f WHERE f.sucursal_id = su.id AND f.cliente_id = @cliente_id))
ORDER BY su.es_principal DESC, su.nombre, su.id;

-- name: CuentasDeCliente :many
SELECT c.id, c.sucursal_id, c.origen, pp.pedido_id, c.pedido_proveedor_id, c.numero_externo, c.fecha, c.plazo_dias,
       c.entregado_en, c.vence_en, c.total, c.anulada_en, c.motivo_anulacion,
       (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0))::bigint AS saldo
FROM cuentas_por_cobrar c
LEFT JOIN pedidos_proveedor pp ON pp.id = c.pedido_proveedor_id
WHERE c.cliente_id = @cliente_id AND c.sucursal_id = ANY(@sucursal_ids::bigint[])
ORDER BY c.fecha DESC, c.id DESC;

-- name: RecibosDeCliente :many
SELECT r.id, r.sucursal_id, r.prefijo, r.numero, r.fecha, r.valor, r.medio, r.referencia, r.anulado_en, r.motivo_anulacion,
       cb.banco, cb.numero AS cuenta_numero
FROM recibos_caja r
LEFT JOIN cuentas_bancarias cb ON cb.id = r.cuenta_bancaria_id
WHERE r.cliente_id = @cliente_id AND r.sucursal_id = ANY(@sucursal_ids::bigint[])
ORDER BY r.fecha DESC, r.id DESC;

-- name: MovimientosSaldoFavorDeCliente :many
SELECT f.id, f.sucursal_id, f.tipo, f.monto, f.recibo_id, f.cuenta_id, f.nota, f.creado_en
FROM movimientos_saldo_favor f
WHERE f.cliente_id = @cliente_id AND f.sucursal_id = ANY(@sucursal_ids::bigint[])
ORDER BY f.id DESC;

-- Recibo para imprimir, con el saldo de cada cuenta antes y después del abono.
-- name: ObtenerRecibo :one
SELECT r.id, r.proveedor_id, r.sucursal_id, su.nombre AS sucursal_nombre, r.cliente_id, cl.razon_social, cl.nit,
       cl.tipo_documento, cl.dv, r.prefijo, r.numero, r.fecha, r.valor, r.medio, r.referencia, r.notas,
       r.anulado_en, r.motivo_anulacion, r.creado_en, u.nombre AS creado_por_nombre,
       cb.banco, cb.tipo AS cuenta_tipo, cb.numero AS cuenta_numero
FROM recibos_caja r
JOIN sucursales su ON su.id = r.sucursal_id
JOIN clientes cl ON cl.id = r.cliente_id
JOIN usuarios u ON u.id = r.creado_por
LEFT JOIN cuentas_bancarias cb ON cb.id = r.cuenta_bancaria_id
WHERE r.id = @id;

-- name: AplicacionesDeRecibo :many
SELECT m.cuenta_id, c.origen, pp.pedido_id, c.numero_externo, (-m.monto)::bigint AS monto,
       (c.total + (SELECT coalesce(sum(m2.monto), 0) FROM movimientos_cartera m2 WHERE m2.cuenta_id = c.id AND m2.id < m.id))::bigint AS saldo_antes
FROM movimientos_cartera m
JOIN cuentas_por_cobrar c ON c.id = m.cuenta_id
LEFT JOIN pedidos_proveedor pp ON pp.id = c.pedido_proveedor_id
WHERE m.recibo_id = @recibo_id AND m.tipo = 'abono'
ORDER BY m.id;

-- Pago final: todo lo que bajó el saldo de la cuenta, con el recibo de cada abono.
-- name: MovimientosDeCuenta :many
SELECT m.id, m.tipo, m.monto, m.creado_en, r.prefijo, r.numero, r.fecha, r.medio, r.anulado_en,
       cb.banco, cb.numero AS cuenta_numero
FROM movimientos_cartera m
LEFT JOIN recibos_caja r ON r.id = m.recibo_id
LEFT JOIN cuentas_bancarias cb ON cb.id = r.cuenta_bancaria_id
WHERE m.cuenta_id = @cuenta_id
ORDER BY m.id;

-- El cliente es de alguna de esas sucursales (sin sucursal_ids: de la cuenta; sin cuenta: de cualquiera).
-- name: ClienteEnSucursales :one
SELECT EXISTS (
    SELECT 1 FROM proveedor_clientes pc
    WHERE pc.cliente_id = @cliente_id
      AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.proveedor_id = sqlc.narg('proveedor_id'))
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
)::boolean;

-- name: DatosCliente :one
SELECT id, razon_social, nit, tipo_documento, dv FROM clientes WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Cartera inicial (Siscontri)
-- ---------------------------------------------------------------------------

-- Por número de documento: primero el NIT (así se registraban), luego otros tipos.
-- name: ClientePorNumeroDocumento :one
SELECT id FROM clientes WHERE nit = @numero ORDER BY (coalesce(tipo_documento, '31') = '31') DESC, id LIMIT 1;

-- name: ClientePorTelefonoCartera :one
SELECT id FROM clientes WHERE telefono = @telefono ORDER BY id LIMIT 1;

-- name: ExisteFacturaExterna :one
SELECT EXISTS (SELECT 1 FROM cuentas_por_cobrar WHERE sucursal_id = @sucursal_id AND numero_externo = @numero_externo)::boolean;

-- name: ExisteSaldoFavorInicial :one
SELECT EXISTS (
    SELECT 1 FROM movimientos_saldo_favor
    WHERE sucursal_id = @sucursal_id AND cliente_id = @cliente_id AND tipo = 'saldo_inicial'
)::boolean;

-- name: FechaCorteCartera :one
SELECT fecha_corte_cartera FROM sucursales WHERE id = @id;

-- La factura pendiente de Siscontri entra con su saldo como total (no se reenvía a la DIAN).
-- name: CrearCuentaSaldoInicial :one
INSERT INTO cuentas_por_cobrar (proveedor_id, sucursal_id, cliente_id, origen, numero_externo, fecha, vence_en,
                                subtotal, descuento, iva, total, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, 'saldo_inicial', @numero_externo, @fecha, @vence_en,
        @saldo, 0, 0, @saldo, @creado_por)
RETURNING id;

-- La devolución del saldo a favor, con su id para el movimiento de caja (fase 7, hallazgo 4).
-- name: DevolverSaldoFavorMovimiento :one
INSERT INTO movimientos_saldo_favor (proveedor_id, sucursal_id, cliente_id, tipo, monto, nota, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, 'devolucion', @monto, sqlc.narg('nota'), @creado_por)
RETURNING id;
