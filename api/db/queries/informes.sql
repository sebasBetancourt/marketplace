-- Informes (fase 9, docs/plan-fase8-9-compras-informes.md, D7 y D10).
--
-- Todas filtran por la cuenta (proveedor_id) y las sucursales visibles de la
-- sesión, y por un rango de días en hora de Colombia. Los documentos de prueba
-- (sandbox) nunca entran. Las consultas traen renglones; el agrupado y los
-- totales los hace la API (internal/informes).

-- ---------------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------------

-- Pedidos entregados en el rango, línea por línea. El vendedor: el copiado al
-- confirmar o, si no hay, quien confirmó.
-- name: InformeLineasPedidos :many
SELECT pp.id AS subpedido_id, pp.pedido_id, pp.sucursal_id, su.nombre AS sucursal, p.cliente_id, c.razon_social AS cliente,
       (ent.entregado_en AT TIME ZONE 'America/Bogota')::date AS fecha, pp.bono_aplicado,
       coalesce(ve.nombre, uc.nombre, '')::text AS vendedor,
       d.id AS detalle_id, d.sku, d.nombre, d.cantidad, coalesce(d.precio_acordado, d.precio_estandar, 0)::bigint AS precio, d.iva_pct,
       coalesce((SELECT string_agg(de.numero, ', ' ORDER BY de.id) FROM documento_subpedidos ds
                 JOIN documentos_electronicos de ON de.id = ds.documento_id
                 WHERE ds.subpedido_id = pp.id AND de.estado = 'validada' AND de.ambiente = 'produccion'), '')::text AS facturas
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
JOIN sucursales su ON su.id = pp.sucursal_id
JOIN detalle_pedido d ON d.pedido_proveedor_id = pp.id
JOIN LATERAL (SELECT max(e.creado_en) AS entregado_en FROM pedido_eventos e
              WHERE e.pedido_proveedor_id = pp.id AND e.estado_nuevo = 'entregado') ent ON true
LEFT JOIN LATERAL (SELECT e.usuario_id FROM pedido_eventos e
                   WHERE e.pedido_proveedor_id = pp.id AND e.estado_nuevo = 'confirmado'
                   ORDER BY e.creado_en DESC LIMIT 1) conf ON true
LEFT JOIN usuarios uc ON uc.id = conf.usuario_id
LEFT JOIN vendedores ve ON ve.id = pp.vendedor_id
WHERE pp.estado = 'entregado' AND pp.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (ent.entregado_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY fecha, pp.id, d.id;

-- Ventas de mostrador no anuladas en el rango, con lo devuelto de cada línea.
-- name: InformeLineasMostrador :many
SELECT v.id AS venta_id, v.prefijo, v.numero, v.sucursal_id, su.nombre AS sucursal, v.cliente_id,
       coalesce(c.razon_social, 'Consumidor final')::text AS cliente, (v.creado_en AT TIME ZONE 'America/Bogota')::date AS fecha,
       coalesce(ve.nombre, u.nombre, '')::text AS vendedor, d.sku, d.nombre, d.cantidad, d.precio, d.iva_pct, d.base, d.iva, d.total,
       coalesce(dev.cantidad, 0)::integer AS devuelto, coalesce(dev.total, 0)::bigint AS total_devuelto,
       coalesce(f.numero, '')::text AS factura
FROM ventas_mostrador v
JOIN detalle_venta_mostrador d ON d.venta_id = v.id
JOIN sucursales su ON su.id = v.sucursal_id
JOIN usuarios u ON u.id = v.creado_por
LEFT JOIN clientes c ON c.id = v.cliente_id
LEFT JOIN vendedores ve ON ve.id = v.vendedor_id
LEFT JOIN documentos_electronicos f ON f.id = v.factura_id AND f.estado = 'validada' AND f.ambiente = 'produccion'
LEFT JOIN LATERAL (SELECT sum(dd.cantidad) AS cantidad, sum(dd.total) AS total
                   FROM detalle_devolucion_mostrador dd WHERE dd.detalle_id = d.id) dev ON true
WHERE v.anulada_en IS NULL AND v.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR v.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (v.creado_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY fecha, v.id, d.id;

-- Facturas, notas crédito y notas débito validadas de producción en el rango,
-- línea por línea, con el origen de la factura (de una nota: el de su factura).
-- name: InformeLineasDocumentos :many
SELECT d.id AS documento_id, d.tipo, d.numero, coalesce(d.origen, f.origen, '')::text AS origen_factura,
       d.sucursal_id, su.nombre AS sucursal, d.cliente_id, (d.cliente ->> 'razon_social')::text AS cliente,
       (d.validado_en AT TIME ZONE 'America/Bogota')::date AS fecha, u.nombre AS vendedor,
       l.codigo, l.nombre, l.cantidad, l.precio, l.descuento, l.iva_pct, l.base, l.iva, l.total
FROM documentos_electronicos d
JOIN detalle_documento_electronico l ON l.documento_id = d.id
JOIN sucursales su ON su.id = d.sucursal_id
JOIN usuarios u ON u.id = d.creado_por
LEFT JOIN documentos_electronicos f ON f.id = d.factura_id
WHERE d.estado = 'validada' AND d.ambiente = 'produccion' AND d.tipo IN ('factura', 'nota_credito', 'nota_debito')
  AND d.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR d.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (d.validado_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY fecha, d.id, l.id;

-- ---------------------------------------------------------------------------
-- Recaudo y caja
-- ---------------------------------------------------------------------------

-- name: InformeRecaudo :many
SELECT m.origen, m.medio, m.cuenta_bancaria_id, coalesce(cb.banco, '')::text AS banco, coalesce(cb.numero, '')::text AS cuenta_numero,
       sum(m.valor)::bigint AS valor, count(*)::integer AS movimientos
FROM movimientos_caja m
LEFT JOIN cuentas_bancarias cb ON cb.id = m.cuenta_bancaria_id
WHERE m.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR m.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND m.fecha BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
  AND m.origen IN ('venta', 'anulacion_venta', 'devolucion', 'recibo', 'anulacion_recibo', 'cobro_pedido',
                   'cobro_factura', 'anulacion_cobro_factura', 'devolucion_saldo_favor', 'ingreso', 'anulacion_ingreso')
GROUP BY m.origen, m.medio, m.cuenta_bancaria_id, cb.banco, cb.numero
ORDER BY m.medio, cb.banco NULLS FIRST, m.origen;

-- Saldos del rango: el efectivo por caja (sucursal) y cada cuenta bancaria.
-- name: InformeSaldosCaja :many
SELECT m.medio, coalesce(CASE WHEN m.medio = 'efectivo' THEN m.sucursal_id END, 0)::bigint AS sucursal_id,
       coalesce(max(su.nombre) FILTER (WHERE m.medio = 'efectivo'), '')::text AS sucursal,
       m.cuenta_bancaria_id, coalesce(cb.banco, '')::text AS banco, coalesce(cb.numero, '')::text AS cuenta_numero,
       coalesce(sum(m.valor) FILTER (WHERE m.fecha < sqlc.arg('desde')::date), 0)::bigint AS inicial,
       coalesce(sum(m.valor) FILTER (WHERE m.fecha >= sqlc.arg('desde')::date AND m.valor > 0), 0)::bigint AS entradas,
       coalesce(sum(m.valor) FILTER (WHERE m.fecha >= sqlc.arg('desde')::date AND m.valor < 0), 0)::bigint AS salidas,
       coalesce(sum(m.valor), 0)::bigint AS final
FROM movimientos_caja m
JOIN sucursales su ON su.id = m.sucursal_id
LEFT JOIN cuentas_bancarias cb ON cb.id = m.cuenta_bancaria_id
WHERE m.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR m.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND m.fecha <= sqlc.arg('hasta')::date
GROUP BY m.medio, (CASE WHEN m.medio = 'efectivo' THEN m.sucursal_id END), m.cuenta_bancaria_id, cb.banco, cb.numero
ORDER BY m.medio, sucursal, cb.banco;

-- name: InformeTurnos :many
SELECT t.id, t.sucursal_id, su.nombre AS sucursal, t.abierto_en, t.cerrado_en, t.base, t.esperado, t.contado,
       ua.nombre AS abierto_por, coalesce(uc.nombre, '')::text AS cerrado_por, coalesce(t.nota_cierre, '')::text AS nota_cierre
FROM turnos_caja t
JOIN sucursales su ON su.id = t.sucursal_id
JOIN usuarios ua ON ua.id = t.abierto_por
LEFT JOIN usuarios uc ON uc.id = t.cerrado_por
WHERE t.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR t.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (t.abierto_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY t.abierto_en;

-- ---------------------------------------------------------------------------
-- Egresos y compras
-- ---------------------------------------------------------------------------

-- Egresos sueltos (los de una compra salen con su compra, para no contarlos dos veces).
-- name: InformeEgresos :many
SELECT e.id, e.fecha, e.sucursal_id, su.nombre AS sucursal, ce.nombre AS categoria, e.deducible, e.beneficiario,
       coalesce(e.beneficiario_documento, '')::text AS beneficiario_documento, e.concepto, e.valor, e.medio
FROM egresos e
JOIN sucursales su ON su.id = e.sucursal_id
JOIN categorias_egreso ce ON ce.id = e.categoria_id
WHERE e.anulado_en IS NULL AND e.compra_id IS NULL AND e.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR e.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND e.fecha BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY e.fecha, e.id;

-- name: InformeLineasCompras :many
SELECT c.id AS compra_id, c.fecha, c.sucursal_id, su.nombre AS sucursal, c.tercero_id, t.razon_social AS tercero,
       t.numero AS tercero_numero, c.soporte, coalesce(c.numero_factura_proveedor, d.numero, '')::text AS numero_soporte,
       coalesce(ce.nombre, 'Compras de mercancía')::text AS categoria, l.deducible, (l.producto_id IS NOT NULL)::boolean AS mercancia,
       l.nombre, l.cantidad, l.base, l.iva_pct, l.iva, l.retenciones, l.total
FROM compras c
JOIN detalle_compra l ON l.compra_id = c.id
JOIN sucursales su ON su.id = c.sucursal_id
JOIN terceros t ON t.id = c.tercero_id
LEFT JOIN categorias_egreso ce ON ce.id = l.categoria_id
LEFT JOIN documentos_electronicos d ON d.id = c.documento_id
WHERE c.anulada_en IS NULL AND c.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR c.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND c.fecha BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY c.fecha, c.id, l.id;

-- ---------------------------------------------------------------------------
-- Movimientos: todo en orden cronológico
-- ---------------------------------------------------------------------------

-- name: InformeMovimientos :many
SELECT x.momento, x.clase, x.tipo, x.sucursal, x.referencia, x.detalle, coalesce(x.medio, '')::text AS medio, x.valor,
       count(*) OVER ()::integer AS total_filas
FROM (
    SELECT m.creado_en AS momento, 'caja'::text AS clase, m.origen AS tipo, su.nombre AS sucursal,
           coalesce(v.prefijo || '-' || lpad(v.numero::text, 4, '0'), r.prefijo || '-' || lpad(r.numero::text, 4, '0'),
                    de.numero, CASE WHEN m.compra_id IS NOT NULL THEN 'Compra ' || m.compra_id END,
                    CASE WHEN m.subpedido_id IS NOT NULL THEN 'Pedido ' || m.subpedido_id END, '')::text AS referencia,
           coalesce(e.concepto, i.concepto, tr.nota, cb.banco, '')::text AS detalle, m.medio::text AS medio, m.valor
    FROM movimientos_caja m
    JOIN sucursales su ON su.id = m.sucursal_id
    LEFT JOIN ventas_mostrador v ON v.id = m.venta_id
    LEFT JOIN recibos_caja r ON r.id = m.recibo_id
    LEFT JOIN documentos_electronicos de ON de.id = m.documento_id
    LEFT JOIN egresos e ON e.id = m.egreso_id
    LEFT JOIN ingresos_caja i ON i.id = m.ingreso_id
    LEFT JOIN traslados_caja tr ON tr.id = m.traslado_id
    LEFT JOIN cuentas_bancarias cb ON cb.id = m.cuenta_bancaria_id
    WHERE m.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR m.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND m.fecha BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
    UNION ALL
    SELECT d.validado_en, 'documento', d.tipo, su.nombre, coalesce(d.numero, '')::text, (d.cliente ->> 'razon_social')::text,
           NULL::text, (CASE WHEN d.tipo IN ('nota_credito', 'nota_ajuste') THEN -d.total ELSE d.total END)::bigint
    FROM documentos_electronicos d
    JOIN sucursales su ON su.id = d.sucursal_id
    WHERE d.estado = 'validada' AND d.ambiente = 'produccion' AND d.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR d.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (d.validado_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
    UNION ALL
    SELECT c.creado_en, 'compra', c.soporte, su.nombre, ('Compra ' || c.id)::text, t.razon_social, c.medio::text, c.total
    FROM compras c
    JOIN sucursales su ON su.id = c.sucursal_id
    JOIN terceros t ON t.id = c.tercero_id
    WHERE c.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR c.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (c.creado_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
    UNION ALL
    SELECT c.anulada_en, 'compra', 'anulacion_compra', su.nombre, ('Compra ' || c.id)::text, coalesce(c.motivo_anulacion, '')::text,
           c.medio::text, -c.total
    FROM compras c
    JOIN sucursales su ON su.id = c.sucursal_id
    WHERE c.anulada_en IS NOT NULL AND c.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR c.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (c.anulada_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
) x
ORDER BY x.momento DESC, x.clase, x.referencia
LIMIT @limite OFFSET @desplazamiento;

-- ---------------------------------------------------------------------------
-- Cartera a una fecha de corte (hallazgo 6)
-- ---------------------------------------------------------------------------

-- Lo que se debía al final del día de corte: las cuentas creadas hasta ese día
-- (y no anuladas para entonces) con sus movimientos hasta ese día. @fin es el
-- inicio del día siguiente al corte, en hora de Colombia.
-- name: InformeCartera :many
WITH saldos AS (
    SELECT c.cliente_id,
           CASE WHEN c.origen = 'pedido' AND (c.entregado_en IS NULL OR c.entregado_en > sqlc.arg('corte')::date) THEN NULL
                ELSE c.vence_en END AS vence_en,
           c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m
                               WHERE m.cuenta_id = c.id AND m.creado_en < sqlc.arg('fin')::timestamptz), 0) AS saldo
    FROM cuentas_por_cobrar c
    WHERE c.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR c.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND c.creado_en < sqlc.arg('fin')::timestamptz AND (c.anulada_en IS NULL OR c.anulada_en >= sqlc.arg('fin')::timestamptz)
), favor AS (
    SELECT f.cliente_id, sum(f.monto) AS saldo_favor
    FROM movimientos_saldo_favor f
    WHERE f.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR f.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND f.creado_en < sqlc.arg('fin')::timestamptz
    GROUP BY f.cliente_id
), cupos AS (
    SELECT pc.cliente_id, sum(pc.cupo) AS cupo
    FROM proveedor_clientes pc
    WHERE pc.proveedor_id = @proveedor_id
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
    GROUP BY pc.cliente_id
), por_cliente AS (
    SELECT s.cliente_id,
           sum(s.saldo) FILTER (WHERE s.vence_en IS NULL) AS por_entregar,
           sum(s.saldo) FILTER (WHERE s.vence_en >= sqlc.arg('corte')::date) AS al_dia,
           sum(s.saldo) FILTER (WHERE sqlc.arg('corte')::date - s.vence_en BETWEEN 1 AND 30) AS d1_30,
           sum(s.saldo) FILTER (WHERE sqlc.arg('corte')::date - s.vence_en BETWEEN 31 AND 60) AS d31_60,
           sum(s.saldo) FILTER (WHERE sqlc.arg('corte')::date - s.vence_en BETWEEN 61 AND 90) AS d61_90,
           sum(s.saldo) FILTER (WHERE sqlc.arg('corte')::date - s.vence_en > 90) AS d90_mas
    FROM saldos s WHERE s.saldo > 0
    GROUP BY s.cliente_id
)
SELECT cl.id AS cliente_id, cl.razon_social, coalesce(cl.nit, '')::text AS nit,
       coalesce(pc.por_entregar, 0)::bigint AS por_entregar, coalesce(pc.al_dia, 0)::bigint AS al_dia,
       coalesce(pc.d1_30, 0)::bigint AS d1_30, coalesce(pc.d31_60, 0)::bigint AS d31_60,
       coalesce(pc.d61_90, 0)::bigint AS d61_90, coalesce(pc.d90_mas, 0)::bigint AS d90_mas,
       coalesce(f.saldo_favor, 0)::bigint AS saldo_favor, coalesce(cu.cupo, 0)::bigint AS cupo,
       (cu.cupo IS NOT NULL)::boolean AS con_cupo
FROM clientes cl
LEFT JOIN por_cliente pc ON pc.cliente_id = cl.id
LEFT JOIN favor f ON f.cliente_id = cl.id
LEFT JOIN cupos cu ON cu.cliente_id = cl.id
WHERE pc.cliente_id IS NOT NULL OR coalesce(f.saldo_favor, 0) <> 0
ORDER BY (coalesce(pc.d1_30, 0) + coalesce(pc.d31_60, 0) + coalesce(pc.d61_90, 0) + coalesce(pc.d90_mas, 0)) DESC,
         cl.razon_social, cl.id;

-- ---------------------------------------------------------------------------
-- Documentos rechazados o atascados
-- ---------------------------------------------------------------------------

-- name: InformeRechazados :many
SELECT d.id, d.tipo, d.estado, d.ambiente, su.nombre AS sucursal, (d.cliente ->> 'razon_social')::text AS contraparte,
       d.total, d.creado_en, d.intentos, coalesce(d.ultimo_error, '')::text AS ultimo_error
FROM documentos_electronicos d
JOIN sucursales su ON su.id = d.sucursal_id
WHERE d.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR d.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (d.estado = 'rechazada' OR (d.estado = 'enviando' AND d.intentos > 0))
  AND (d.creado_en AT TIME ZONE 'America/Bogota')::date BETWEEN sqlc.arg('desde')::date AND sqlc.arg('hasta')::date
ORDER BY d.creado_en DESC;
