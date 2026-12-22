-- Caja (docs/plan-fase5-mostrador-caja.md): turnos, movimientos, egresos,
-- otros ingresos, traslados, categorías y saldos.

-- ---------------------------------------------------------------------------
-- Turnos
-- ---------------------------------------------------------------------------

-- El turno abierto, bloqueado: toda escritura en efectivo pasa por aquí, así
-- se serializa con el cierre y con las demás salidas de efectivo.
-- name: TurnoAbiertoParaEscribir :one
SELECT id, proveedor_id, base FROM turnos_caja
WHERE sucursal_id = @sucursal_id AND cerrado_en IS NULL
FOR UPDATE;

-- name: TurnoAbiertoID :one
SELECT id FROM turnos_caja WHERE sucursal_id = @sucursal_id AND cerrado_en IS NULL;

-- name: AbrirTurno :one
INSERT INTO turnos_caja (proveedor_id, sucursal_id, base, abierto_por)
VALUES (@proveedor_id, @sucursal_id, @base, @usuario_id)
RETURNING id;

-- name: CerrarTurno :exec
UPDATE turnos_caja
SET cerrado_por = @usuario_id, cerrado_en = now(), esperado = @esperado, contado = @contado,
    nota_cierre = sqlc.narg('nota')
WHERE id = @id AND cerrado_en IS NULL;

-- name: ObtenerTurno :one
SELECT t.id, t.proveedor_id, t.sucursal_id, s.nombre AS sucursal, t.base, t.abierto_en, ua.nombre AS abierto_por,
       t.cerrado_en, uc.nombre AS cerrado_por, t.esperado, t.contado, t.nota_cierre
FROM turnos_caja t
JOIN sucursales s ON s.id = t.sucursal_id
JOIN usuarios ua ON ua.id = t.abierto_por
LEFT JOIN usuarios uc ON uc.id = t.cerrado_por
WHERE t.id = @id;

-- El último turno de la sucursal (abierto o, si no hay, el último cerrado).
-- name: UltimoTurno :one
SELECT id FROM turnos_caja WHERE sucursal_id = @sucursal_id
ORDER BY (cerrado_en IS NULL) DESC, abierto_en DESC
LIMIT 1;

-- name: ListarTurnos :many
SELECT t.id, t.sucursal_id, s.nombre AS sucursal, t.base, t.abierto_en, ua.nombre AS abierto_por,
       t.cerrado_en, uc.nombre AS cerrado_por, t.esperado, t.contado
FROM turnos_caja t
JOIN sucursales s ON s.id = t.sucursal_id
JOIN usuarios ua ON ua.id = t.abierto_por
LEFT JOIN usuarios uc ON uc.id = t.cerrado_por
WHERE t.proveedor_id = @proveedor_id AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR t.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY t.abierto_en DESC
LIMIT @limite OFFSET @desplazamiento;

-- Efectivo del turno: base + lo que entró y salió en efectivo.
-- name: EfectivoDelTurno :one
SELECT (t.base + coalesce((SELECT sum(m.valor) FROM movimientos_caja m
                           WHERE m.turno_id = t.id AND m.medio = 'efectivo'), 0))::bigint
FROM turnos_caja t WHERE t.id = @id;

-- Lo del turno por medio y origen (para el resumen y el cierre).
-- name: TotalesDelTurno :many
SELECT medio, origen, count(*)::integer AS cantidad, sum(valor)::bigint AS valor
FROM movimientos_caja
WHERE turno_id = @turno_id
GROUP BY medio, origen
ORDER BY medio, origen;

-- ---------------------------------------------------------------------------
-- Movimientos
-- ---------------------------------------------------------------------------

-- name: CrearMovimientoCaja :exec
INSERT INTO movimientos_caja (
    proveedor_id, sucursal_id, medio, turno_id, cuenta_bancaria_id, valor, origen, fecha,
    venta_id, devolucion_id, recibo_id, subpedido_id, ingreso_id, egreso_id, traslado_id, documento_id, saldo_favor_id,
    compra_id, creado_por
) VALUES (
    @proveedor_id, @sucursal_id, @medio, sqlc.narg('turno_id'), sqlc.narg('cuenta_bancaria_id'), @valor, @origen, @fecha,
    sqlc.narg('venta_id'), sqlc.narg('devolucion_id'), sqlc.narg('recibo_id'), sqlc.narg('subpedido_id'),
    sqlc.narg('ingreso_id'), sqlc.narg('egreso_id'), sqlc.narg('traslado_id'), sqlc.narg('documento_id'),
    sqlc.narg('saldo_favor_id'), sqlc.narg('compra_id'), @creado_por
);

-- Un recibo registrado antes de la caja no tiene movimiento: su anulación tampoco lo lleva.
-- name: ReciboTieneMovimientoCaja :one
SELECT EXISTS (SELECT 1 FROM movimientos_caja WHERE recibo_id = @recibo_id AND origen = 'recibo');

-- Todo lo que entró y salió, con el documento de origen para mostrarlo.
-- name: ListarMovimientosCaja :many
SELECT m.id, m.sucursal_id, s.nombre AS sucursal, m.medio, m.turno_id, m.cuenta_bancaria_id,
       cb.banco AS cuenta_banco, cb.numero AS cuenta_numero,
       m.valor, m.origen, m.fecha, m.creado_en, u.nombre AS creado_por,
       m.venta_id, v.prefijo AS venta_prefijo, v.numero AS venta_numero,
       m.recibo_id, r.prefijo AS recibo_prefijo, r.numero AS recibo_numero,
       m.subpedido_id, pp.pedido_id,
       m.egreso_id, e.concepto AS egreso_concepto, ce.nombre AS egreso_categoria,
       m.ingreso_id, i.concepto AS ingreso_concepto,
       m.devolucion_id, m.traslado_id, tr.sentido AS traslado_sentido,
       count(*) OVER ()::integer AS total_filas
FROM movimientos_caja m
JOIN sucursales s ON s.id = m.sucursal_id
JOIN usuarios u ON u.id = m.creado_por
LEFT JOIN cuentas_bancarias cb ON cb.id = m.cuenta_bancaria_id
LEFT JOIN ventas_mostrador v ON v.id = m.venta_id
LEFT JOIN recibos_caja r ON r.id = m.recibo_id
LEFT JOIN pedidos_proveedor pp ON pp.id = m.subpedido_id
LEFT JOIN egresos e ON e.id = m.egreso_id
LEFT JOIN categorias_egreso ce ON ce.id = e.categoria_id
LEFT JOIN ingresos_caja i ON i.id = m.ingreso_id
LEFT JOIN traslados_caja tr ON tr.id = m.traslado_id
WHERE m.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR m.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('turno_id')::bigint IS NULL OR m.turno_id = sqlc.narg('turno_id'))
  AND (sqlc.narg('cuenta_id')::bigint IS NULL OR m.cuenta_bancaria_id = sqlc.narg('cuenta_id'))
  AND (sqlc.narg('medio')::text IS NULL OR m.medio = sqlc.narg('medio'))
  AND (sqlc.narg('origen')::text IS NULL OR m.origen = sqlc.narg('origen'))
  AND (sqlc.narg('desde')::date IS NULL OR m.fecha >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::date IS NULL OR m.fecha <= sqlc.narg('hasta'))
ORDER BY m.creado_en DESC, m.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- ---------------------------------------------------------------------------
-- Saldos de las cuentas bancarias (D11)
-- ---------------------------------------------------------------------------

-- Las cuentas que usa la sucursal (las suyas y las de toda la cuenta), con su
-- saldo: la suma de sus movimientos desde el saldo inicial.
-- name: SaldosCuentas :many
SELECT cb.id, cb.banco, cb.tipo, cb.numero, cb.sucursal_id, cb.activa,
       coalesce((SELECT sum(m.valor) FROM movimientos_caja m WHERE m.cuenta_bancaria_id = cb.id), 0)::bigint AS saldo,
       (SELECT m.fecha FROM movimientos_caja m WHERE m.cuenta_bancaria_id = cb.id AND m.origen = 'saldo_inicial') AS saldo_inicial_fecha
FROM cuentas_bancarias cb
WHERE cb.proveedor_id = @proveedor_id
  AND (cb.sucursal_id IS NULL OR sqlc.narg('sucursal_ids')::bigint[] IS NULL OR cb.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY cb.activa DESC, cb.banco, cb.id;

-- name: CuentaBancariaDeCuenta :one
SELECT id, sucursal_id FROM cuentas_bancarias WHERE id = @id AND proveedor_id = @proveedor_id;

-- ---------------------------------------------------------------------------
-- Categorías de egreso
-- ---------------------------------------------------------------------------

-- name: ListarCategoriasEgreso :many
SELECT id, nombre, activa FROM categorias_egreso
WHERE proveedor_id = @proveedor_id
ORDER BY activa DESC, nombre;

-- name: CrearCategoriaEgreso :one
INSERT INTO categorias_egreso (proveedor_id, nombre) VALUES (@proveedor_id, @nombre)
RETURNING id;

-- name: EditarCategoriaEgreso :execrows
UPDATE categorias_egreso SET nombre = @nombre, activa = @activa
WHERE id = @id AND proveedor_id = @proveedor_id;

-- name: CategoriaEgresoActiva :one
SELECT EXISTS (SELECT 1 FROM categorias_egreso WHERE id = @id AND proveedor_id = @proveedor_id AND activa);

-- ---------------------------------------------------------------------------
-- Egresos
-- ---------------------------------------------------------------------------

-- name: CrearEgreso :one
INSERT INTO egresos (
    proveedor_id, sucursal_id, fecha, valor, medio, cuenta_bancaria_id, turno_id, categoria_id, deducible,
    beneficiario, beneficiario_documento, concepto, adjunto, creado_por
) VALUES (
    @proveedor_id, @sucursal_id, @fecha, @valor, @medio, sqlc.narg('cuenta_bancaria_id'), sqlc.narg('turno_id'),
    @categoria_id, @deducible, @beneficiario, sqlc.narg('beneficiario_documento'), @concepto, sqlc.narg('adjunto'), @creado_por
)
RETURNING id;

-- name: FijarTurnoEgreso :exec
UPDATE egresos SET turno_id = @turno_id WHERE id = @id;

-- name: ObtenerEgreso :one
SELECT e.id, e.proveedor_id, e.sucursal_id, s.nombre AS sucursal, e.fecha, e.valor, e.medio, e.cuenta_bancaria_id,
       cb.banco AS cuenta_banco, cb.numero AS cuenta_numero, e.turno_id, e.categoria_id, ce.nombre AS categoria,
       e.deducible, e.beneficiario, e.beneficiario_documento, e.concepto, e.adjunto,
       e.anulado_en, e.motivo_anulacion, e.creado_en, u.nombre AS creado_por
FROM egresos e
JOIN sucursales s ON s.id = e.sucursal_id
JOIN categorias_egreso ce ON ce.id = e.categoria_id
JOIN usuarios u ON u.id = e.creado_por
LEFT JOIN cuentas_bancarias cb ON cb.id = e.cuenta_bancaria_id
WHERE e.id = @id;

-- name: ListarEgresos :many
SELECT e.id, e.sucursal_id, s.nombre AS sucursal, e.fecha, e.valor, e.medio, ce.nombre AS categoria, e.deducible,
       e.beneficiario, e.concepto, (e.adjunto IS NOT NULL)::boolean AS con_soporte, e.anulado_en,
       u.nombre AS creado_por, count(*) OVER ()::integer AS total_filas
FROM egresos e
JOIN sucursales s ON s.id = e.sucursal_id
JOIN categorias_egreso ce ON ce.id = e.categoria_id
JOIN usuarios u ON u.id = e.creado_por
WHERE e.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR e.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('categoria_id')::bigint IS NULL OR e.categoria_id = sqlc.narg('categoria_id'))
  AND (sqlc.narg('deducible')::boolean IS NULL OR e.deducible = sqlc.narg('deducible'))
  AND (sqlc.narg('desde')::date IS NULL OR e.fecha >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::date IS NULL OR e.fecha <= sqlc.narg('hasta'))
ORDER BY e.fecha DESC, e.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: EgresoParaAnular :one
SELECT id, proveedor_id, sucursal_id, valor, medio, cuenta_bancaria_id, concepto, anulado_en, compra_id
FROM egresos WHERE id = @id
FOR UPDATE;

-- name: AnularEgreso :exec
UPDATE egresos SET anulado_en = now(), anulado_por = @usuario_id, motivo_anulacion = @motivo
WHERE id = @id AND anulado_en IS NULL;

-- ---------------------------------------------------------------------------
-- Otros ingresos
-- ---------------------------------------------------------------------------

-- name: CrearIngresoCaja :one
INSERT INTO ingresos_caja (proveedor_id, sucursal_id, fecha, valor, medio, cuenta_bancaria_id, turno_id, concepto, creado_por)
VALUES (@proveedor_id, @sucursal_id, @fecha, @valor, @medio, sqlc.narg('cuenta_bancaria_id'), sqlc.narg('turno_id'), @concepto, @creado_por)
RETURNING id;

-- name: FijarTurnoIngreso :exec
UPDATE ingresos_caja SET turno_id = @turno_id WHERE id = @id;

-- name: IngresoParaAnular :one
SELECT id, proveedor_id, sucursal_id, valor, medio, cuenta_bancaria_id, concepto, anulado_en
FROM ingresos_caja WHERE id = @id
FOR UPDATE;

-- name: AnularIngresoCaja :exec
UPDATE ingresos_caja SET anulado_en = now(), anulado_por = @usuario_id, motivo_anulacion = @motivo
WHERE id = @id AND anulado_en IS NULL;

-- ---------------------------------------------------------------------------
-- Traslados entre la caja y una cuenta (D17)
-- ---------------------------------------------------------------------------

-- name: CrearTraslado :one
INSERT INTO traslados_caja (proveedor_id, sucursal_id, turno_id, cuenta_bancaria_id, sentido, valor, nota, creado_por)
VALUES (@proveedor_id, @sucursal_id, @turno_id, @cuenta_bancaria_id, @sentido, @valor, sqlc.narg('nota'), @creado_por)
RETURNING id;
