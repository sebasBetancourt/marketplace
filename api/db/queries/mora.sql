-- Intereses de mora, pérdida de bonos por mora y prueba de entrega
-- (docs/plan-fase10-mora-entrega.md).

-- ---------------------------------------------------------------------------
-- Configuración (D1, D2)
-- ---------------------------------------------------------------------------

-- name: ConfigMoraSucursales :many
SELECT s.id, s.nombre, s.activa, s.tasa_mora_mensual, s.dias_perdida_bono, s.foto_entrega_obligatoria
FROM sucursales s
WHERE s.proveedor_id = @proveedor_id
ORDER BY s.es_principal DESC, s.nombre;

-- name: ConfigurarMoraSucursal :execrows
UPDATE sucursales
SET tasa_mora_mensual = @tasa_mora_mensual, dias_perdida_bono = @dias_perdida_bono,
    foto_entrega_obligatoria = @foto_entrega_obligatoria, actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- name: FotoEntregaObligatoria :one
SELECT foto_entrega_obligatoria FROM sucursales WHERE id = @id;

-- name: UsuraVigente :one
SELECT vigente_desde, tasa_ea FROM tasas_usura
WHERE vigente_desde <= sqlc.arg('fecha')::date
ORDER BY vigente_desde DESC
LIMIT 1;

-- name: ListarUsura :many
SELECT t.vigente_desde, t.tasa_ea, t.creado_en, u.nombre AS creado_por
FROM tasas_usura t JOIN usuarios u ON u.id = t.creado_por
ORDER BY t.vigente_desde DESC
LIMIT 36;

-- name: RegistrarUsura :exec
INSERT INTO tasas_usura (vigente_desde, tasa_ea, creado_por) VALUES (@vigente_desde, @tasa_ea, @creado_por)
ON CONFLICT (vigente_desde) DO UPDATE SET tasa_ea = EXCLUDED.tasa_ea, creado_por = EXCLUDED.creado_por, creado_en = now();

-- La tasa más alta que cobra la cuenta (sucursales y clientes): no puede quedar por encima de la usura.
-- name: TasaMoraMaxima :one
SELECT greatest(
    coalesce((SELECT max(s.tasa_mora_mensual) FROM sucursales s WHERE s.proveedor_id = @proveedor_id), 0),
    coalesce((SELECT max(pc.tasa_mora_mensual) FROM proveedor_clientes pc WHERE pc.proveedor_id = @proveedor_id), 0)
)::integer;

-- name: FijarTasaMoraCliente :execrows
UPDATE proveedor_clientes SET tasa_mora_mensual = sqlc.narg('tasa_mora_mensual')
WHERE cliente_id = @cliente_id AND sucursal_id = @sucursal_id AND proveedor_id = @proveedor_id;

-- name: TasaMoraCliente :one
SELECT pc.tasa_mora_mensual, s.tasa_mora_mensual AS tasa_sucursal
FROM proveedor_clientes pc JOIN sucursales s ON s.id = pc.sucursal_id
WHERE pc.cliente_id = @cliente_id AND pc.sucursal_id = @sucursal_id AND pc.proveedor_id = @proveedor_id;

-- ---------------------------------------------------------------------------
-- Intereses (D3, D4)
-- ---------------------------------------------------------------------------

-- Cuentas que pueden generar intereses hasta @hasta (ayer): vencidas, con tasa,
-- y con saldo o con una propuesta abierta. ultimo_hasta: hasta dónde ya se
-- aprobó o descartó.
-- name: CuentasParaMora :many
SELECT c.id, c.proveedor_id, c.sucursal_id, c.cliente_id, c.origen, c.total, c.vence_en,
       (c.creado_en AT TIME ZONE 'America/Bogota')::date AS creada,
       coalesce(pc.tasa_mora_mensual, s.tasa_mora_mensual)::integer AS tasa,
       (SELECT max(i.hasta) FROM intereses_mora i WHERE i.cuenta_id = c.id AND i.estado <> 'propuesto')::date AS ultimo_hasta
FROM cuentas_por_cobrar c
JOIN sucursales s ON s.id = c.sucursal_id
LEFT JOIN proveedor_clientes pc ON pc.cliente_id = c.cliente_id AND pc.sucursal_id = c.sucursal_id
WHERE c.anulada_en IS NULL AND c.vence_en IS NOT NULL AND c.vence_en < sqlc.arg('hasta')::date
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR c.proveedor_id = sqlc.narg('proveedor_id'))
  AND coalesce(pc.tasa_mora_mensual, s.tasa_mora_mensual) > 0
  AND ((c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0)) > 0
       OR EXISTS (SELECT 1 FROM intereses_mora i WHERE i.cuenta_id = c.id AND i.estado = 'propuesto'))
ORDER BY c.id;

-- Los movimientos que cambian el saldo base, por día. Los intereses (el
-- movimiento o su nota débito) no cuentan: interés simple.
-- name: MovimientosParaMora :many
SELECT coalesce(r.fecha, (m.creado_en AT TIME ZONE 'America/Bogota')::date)::date AS dia, m.monto
FROM movimientos_cartera m
LEFT JOIN recibos_caja r ON r.id = m.recibo_id
WHERE m.cuenta_id = @cuenta_id AND m.tipo <> 'intereses'
  AND (m.documento_id IS NULL OR m.documento_id NOT IN (SELECT i.documento_id FROM intereses_mora i WHERE i.documento_id IS NOT NULL))
ORDER BY dia, m.id;

-- name: GuardarPropuestaInteres :exec
INSERT INTO intereses_mora (proveedor_id, sucursal_id, cliente_id, cuenta_id, desde, hasta, dias, valor, tasa_mensual)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, @cuenta_id, @desde, @hasta, @dias, @valor, @tasa_mensual)
ON CONFLICT (cuenta_id) WHERE estado = 'propuesto'
DO UPDATE SET desde = EXCLUDED.desde, hasta = EXCLUDED.hasta, dias = EXCLUDED.dias, valor = EXCLUDED.valor,
              tasa_mensual = EXCLUDED.tasa_mensual, actualizado_en = now();

-- name: BorrarPropuestaVacia :exec
DELETE FROM intereses_mora WHERE cuenta_id = @cuenta_id AND estado = 'propuesto' AND valor = 0;

-- name: ListarIntereses :many
SELECT i.id, i.sucursal_id, s.nombre AS sucursal, i.cliente_id, cl.razon_social, i.cuenta_id, c.origen,
       pp.pedido_id, c.numero_externo, c.vence_en, i.desde, i.hasta, i.dias, i.valor, i.tasa_mensual, i.estado,
       i.documento_id, d.numero AS documento_numero, i.motivo_descarte, i.resuelto_en, u.nombre AS resuelto_por,
       (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0))::bigint AS saldo_cuenta,
       count(*) OVER ()::integer AS total_filas
FROM intereses_mora i
JOIN sucursales s ON s.id = i.sucursal_id
JOIN clientes cl ON cl.id = i.cliente_id
JOIN cuentas_por_cobrar c ON c.id = i.cuenta_id
LEFT JOIN pedidos_proveedor pp ON pp.id = c.pedido_proveedor_id
LEFT JOIN documentos_electronicos d ON d.id = i.documento_id
LEFT JOIN usuarios u ON u.id = i.resuelto_por
WHERE i.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR i.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('estado')::text IS NULL OR i.estado = sqlc.narg('estado'))
  AND (i.estado <> 'propuesto' OR i.valor > 0)
ORDER BY (i.estado = 'propuesto') DESC, i.valor DESC, i.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: InteresParaResolver :one
SELECT i.id, i.proveedor_id, i.sucursal_id, i.cliente_id, i.cuenta_id, i.desde, i.hasta, i.dias, i.valor,
       i.tasa_mensual, i.estado, c.origen, c.documento_id AS cuenta_documento_id, c.pedido_proveedor_id
FROM intereses_mora i JOIN cuentas_por_cobrar c ON c.id = i.cuenta_id
WHERE i.id = @id
FOR UPDATE OF i;

-- La factura validada de producción de la venta de una cuenta (para la nota
-- débito de intereses): la de la factura directa, la de la nota débito o la
-- última del pedido.
-- name: FacturaDeCuenta :one
SELECT d.id FROM documentos_electronicos d
WHERE d.tipo = 'factura' AND d.estado = 'validada' AND d.ambiente = 'produccion'
  AND (d.id = sqlc.narg('documento_id')
       OR d.id = (SELECT nd.factura_id FROM documentos_electronicos nd WHERE nd.id = sqlc.narg('documento_id'))
       OR d.id IN (SELECT ds.documento_id FROM documento_subpedidos ds WHERE ds.subpedido_id = sqlc.narg('subpedido_id')))
ORDER BY d.id DESC
LIMIT 1;

-- name: ResolverInteres :exec
UPDATE intereses_mora
SET estado = @estado, documento_id = sqlc.narg('documento_id'), motivo_descarte = sqlc.narg('motivo_descarte'),
    resuelto_por = @resuelto_por, resuelto_en = now(), actualizado_en = now()
WHERE id = @id AND estado = 'propuesto';

-- name: CrearMovimientoIntereses :exec
INSERT INTO movimientos_cartera (cuenta_id, tipo, monto, interes_id, creado_por)
VALUES (@cuenta_id, 'intereses', @monto, @interes_id, @creado_por);

-- Intereses por aprobar de un cliente (estado de cuenta del panel).
-- name: InteresesPropuestosDeCliente :many
SELECT i.cuenta_id, i.desde, i.hasta, i.valor FROM intereses_mora i
WHERE i.cliente_id = @cliente_id AND i.sucursal_id = ANY(@sucursal_ids::bigint[]) AND i.estado = 'propuesto' AND i.valor > 0;

-- ---------------------------------------------------------------------------
-- Pérdida de bonos (D6)
-- ---------------------------------------------------------------------------

-- Cuentas de pedidos vencidas hace N días o más (N de la sucursal), con saldo y
-- con bono ganado sin perder.
-- name: CuentasParaPerdidaBono :many
SELECT c.id, c.proveedor_id, c.sucursal_id, c.cliente_id, c.pedido_proveedor_id, c.vence_en, s.dias_perdida_bono
FROM cuentas_por_cobrar c
JOIN sucursales s ON s.id = c.sucursal_id
JOIN pedidos_proveedor pp ON pp.id = c.pedido_proveedor_id
WHERE c.origen = 'pedido' AND c.anulada_en IS NULL AND c.bono_perdido_en IS NULL AND c.vence_en IS NOT NULL
  AND s.dias_perdida_bono > 0 AND pp.bono_ganado > 0
  AND (sqlc.arg('hoy')::date - c.vence_en) >= s.dias_perdida_bono
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR c.proveedor_id = sqlc.narg('proveedor_id'))
  AND (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0)) > 0
ORDER BY c.id
FOR UPDATE OF c SKIP LOCKED;

-- name: MarcarBonoPerdido :exec
UPDATE cuentas_por_cobrar SET bono_perdido_en = now() WHERE id = @id AND bono_perdido_en IS NULL;

-- El bono en riesgo de cada cuenta (aviso desde 5 días antes): lo que queda
-- disponible de los lotes ganados con ese pedido. fecha_limite: el último día
-- para pagar sin perderlo.
-- name: BonosEnRiesgo :many
SELECT c.id AS cuenta_id, c.sucursal_id, (c.vence_en + s.dias_perdida_bono - 1)::date AS fecha_limite,
       coalesce((SELECT sum(b.monto_disponible) FROM bonos b
                 WHERE b.pedido_proveedor_id = c.pedido_proveedor_id AND b.monto_disponible > 0
                   AND (b.vence_en IS NULL OR b.vence_en > now())), 0)::bigint AS valor
FROM cuentas_por_cobrar c
JOIN sucursales s ON s.id = c.sucursal_id
WHERE c.cliente_id = @cliente_id AND c.sucursal_id = ANY(@sucursal_ids::bigint[])
  AND c.origen = 'pedido' AND c.anulada_en IS NULL AND c.bono_perdido_en IS NULL AND c.vence_en IS NOT NULL
  AND s.dias_perdida_bono > 0
  AND (c.vence_en + s.dias_perdida_bono - 6) <= sqlc.arg('hoy')::date
  AND (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0)) > 0;

-- ---------------------------------------------------------------------------
-- Prueba de entrega (D7)
-- ---------------------------------------------------------------------------

-- name: CrearEntrega :one
INSERT INTO entregas_subpedido (proveedor_id, sucursal_id, subpedido_id, guia_id, foto, nota, origen, estado, creado_por, resuelto_por, resuelto_en)
VALUES (@proveedor_id, @sucursal_id, @subpedido_id, sqlc.narg('guia_id'), sqlc.narg('foto'), sqlc.narg('nota'), @origen, sqlc.arg('estado'),
        sqlc.narg('creado_por'), sqlc.narg('resuelto_por'), CASE WHEN sqlc.arg('estado')::text = 'confirmada' THEN now() END)
RETURNING id;

-- name: EntregaReportada :one
SELECT id, foto, nota, creado_en FROM entregas_subpedido
WHERE subpedido_id = @subpedido_id AND estado = 'reportada'
FOR UPDATE;

-- name: ConfirmarEntrega :exec
UPDATE entregas_subpedido SET estado = 'confirmada', resuelto_por = @usuario_id, resuelto_en = now()
WHERE id = @id AND estado = 'reportada';

-- name: RechazarEntrega :execrows
UPDATE entregas_subpedido SET estado = 'rechazada', resuelto_por = @usuario_id, resuelto_en = now(), motivo_rechazo = @motivo
WHERE subpedido_id = @subpedido_id AND estado = 'reportada';

-- La entrega vigente de un subpedido: la confirmada o, si no, la reportada.
-- name: EntregaDeSubpedido :one
SELECT e.id, e.estado, e.origen, e.foto, e.nota, e.creado_en, e.resuelto_en, u.nombre AS creado_por, ur.nombre AS resuelto_por
FROM entregas_subpedido e
LEFT JOIN usuarios u ON u.id = e.creado_por
LEFT JOIN usuarios ur ON ur.id = e.resuelto_por
WHERE e.subpedido_id = @subpedido_id AND e.estado IN ('confirmada', 'reportada')
ORDER BY (e.estado = 'confirmada') DESC, e.id DESC
LIMIT 1;

-- Para servir la foto a la ferretería: solo la de un subpedido suyo.
-- name: FotoEntregaDeCliente :one
SELECT e.foto FROM entregas_subpedido e
JOIN pedidos_proveedor pp ON pp.id = e.subpedido_id
JOIN pedidos p ON p.id = pp.pedido_id
WHERE e.subpedido_id = @subpedido_id AND p.cliente_id = @cliente_id AND e.estado = 'confirmada' AND e.foto IS NOT NULL;

-- Si la nota débito no se pudo emitir, la propuesta vuelve a quedar abierta.
-- name: ReabrirInteres :exec
UPDATE intereses_mora SET estado = 'propuesto', resuelto_por = NULL, resuelto_en = NULL, actualizado_en = now()
WHERE id = @id AND estado = 'aprobado' AND documento_id IS NULL;

-- name: FijarDocumentoInteres :exec
UPDATE intereses_mora SET documento_id = @documento_id, actualizado_en = now() WHERE id = @id;

-- Una sola corrida de la tarea a la vez, aunque haya varias instancias de la API.
-- name: CandadoMora :one
SELECT pg_try_advisory_xact_lock(72430010)::boolean;
