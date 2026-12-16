-- Reglas de bono. Son de una sucursal. Con proveedor_id: solo las de esa
-- cuenta (y con sucursal_ids, solo esas sucursales); sin él (superadmin): todas.

-- name: ListarReglasBono :many
SELECT r.id, r.proveedor_id, pr.nombre AS proveedor_nombre, r.sucursal_id, su.nombre AS sucursal_nombre, r.nombre, r.alcance,
       r.producto_id, p.nombre AS producto_nombre, p.sku AS producto_sku, p.precio AS producto_precio,
       r.categoria_id, c.nombre AS categoria_nombre,
       r.cantidad_minima, r.porcentaje_bp, r.vigente_desde, r.vigente_hasta, r.vence_dias, r.activa,
       r.creado_en, r.actualizado_en,
       (r.activa AND r.vigente_desde <= (now() AT TIME ZONE 'America/Bogota')::date AND (r.vigente_hasta IS NULL OR r.vigente_hasta >= (now() AT TIME ZONE 'America/Bogota')::date))::boolean AS vigente
FROM reglas_bono r
JOIN proveedores pr ON pr.id = r.proveedor_id
JOIN sucursales su ON su.id = r.sucursal_id
LEFT JOIN productos p ON p.id = r.producto_id
LEFT JOIN categorias c ON c.id = r.categoria_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR r.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR r.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('activa')::boolean IS NULL OR r.activa = sqlc.narg('activa'))
ORDER BY r.activa DESC, r.actualizado_en DESC, r.id DESC;

-- name: ObtenerReglaBono :one
SELECT r.id, r.proveedor_id, pr.nombre AS proveedor_nombre, r.sucursal_id, su.nombre AS sucursal_nombre, r.nombre, r.alcance,
       r.producto_id, p.nombre AS producto_nombre, p.sku AS producto_sku, p.precio AS producto_precio,
       r.categoria_id, c.nombre AS categoria_nombre,
       r.cantidad_minima, r.porcentaje_bp, r.vigente_desde, r.vigente_hasta, r.vence_dias, r.activa,
       r.creado_en, r.actualizado_en,
       (r.activa AND r.vigente_desde <= (now() AT TIME ZONE 'America/Bogota')::date AND (r.vigente_hasta IS NULL OR r.vigente_hasta >= (now() AT TIME ZONE 'America/Bogota')::date))::boolean AS vigente
FROM reglas_bono r
JOIN proveedores pr ON pr.id = r.proveedor_id
JOIN sucursales su ON su.id = r.sucursal_id
LEFT JOIN productos p ON p.id = r.producto_id
LEFT JOIN categorias c ON c.id = r.categoria_id
WHERE r.id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR r.proveedor_id = sqlc.narg('proveedor_id'));

-- name: CrearReglaBono :one
INSERT INTO reglas_bono (proveedor_id, sucursal_id, nombre, alcance, producto_id, categoria_id, cantidad_minima,
                         porcentaje_bp, vigente_desde, vigente_hasta, vence_dias, activa, creado_por)
VALUES (@proveedor_id, @sucursal_id, @nombre, @alcance, sqlc.narg('producto_id'), sqlc.narg('categoria_id'), @cantidad_minima,
        @porcentaje_bp, @vigente_desde, sqlc.narg('vigente_hasta'), sqlc.narg('vence_dias'), @activa, @creado_por)
RETURNING id;

-- name: ActualizarReglaBono :execrows
UPDATE reglas_bono
SET nombre = @nombre, alcance = @alcance, producto_id = sqlc.narg('producto_id'), categoria_id = sqlc.narg('categoria_id'),
    cantidad_minima = @cantidad_minima, porcentaje_bp = @porcentaje_bp, vigente_desde = @vigente_desde,
    vigente_hasta = sqlc.narg('vigente_hasta'), vence_dias = sqlc.narg('vence_dias'), activa = @activa,
    actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- El producto debe ser de la sucursal de la regla (aunque esté inactivo).
-- name: ProductoEsDeSucursal :one
SELECT EXISTS (SELECT 1 FROM productos WHERE id = @id AND sucursal_id = @sucursal_id);

-- ---------------------------------------------------------------------------
-- Cálculo del bono
-- ---------------------------------------------------------------------------

-- Reglas que daban bono en una fecha (en Colombia).
-- name: ReglasVigentesEn :many
SELECT id, alcance, producto_id, categoria_id, cantidad_minima, porcentaje_bp, vence_dias, vigente_hasta
FROM reglas_bono
WHERE sucursal_id = @sucursal_id AND activa
  AND vigente_desde <= @fecha::date AND (vigente_hasta IS NULL OR vigente_hasta >= @fecha::date);

-- Categoría y categoría padre de varios productos (para reglas por categoría).
-- name: CategoriasDeProductos :many
SELECT p.id, p.categoria_id, c.padre_id
FROM productos p
LEFT JOIN categorias c ON c.id = p.categoria_id
WHERE p.id = ANY(@ids::bigint[]);

-- name: FijarBonoDetalle :exec
UPDATE detalle_pedido SET bono_regla_id = sqlc.narg('bono_regla_id'), bono_bp = sqlc.narg('bono_bp')
WHERE id = @id;

-- Líneas de un subpedido para calcular el bono al entregar.
-- name: DetallesParaBono :many
SELECT id, producto_id, cantidad, coalesce(precio_acordado, precio_estandar, 0)::bigint AS precio,
       bono_regla_id, bono_bp
FROM detalle_pedido
WHERE pedido_proveedor_id = @pedido_proveedor_id
ORDER BY id;

-- name: SubpedidoBono :one
SELECT pp.id, pp.proveedor_id, pp.sucursal_id, p.cliente_id, p.creado_en, pp.bono_usado, pp.bono_aplicado, pp.bono_ganado, pp.bono_evaluado
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
WHERE pp.id = @id;

-- name: MarcarBonoUsado :exec
UPDATE pedidos_proveedor SET bono_usado = @bono_usado, bono_evaluado = true WHERE id = @id;

-- name: MarcarBonoEvaluado :exec
UPDATE pedidos_proveedor SET bono_evaluado = true WHERE id = @id;

-- name: AplicarBonoSubpedido :exec
UPDATE pedidos_proveedor SET bono_aplicado = @bono_aplicado WHERE id = @id;

-- name: GanarBonoSubpedido :exec
UPDATE pedidos_proveedor SET bono_ganado = @bono_ganado WHERE id = @id;

-- Total sin IVA del subpedido con los precios acordados (después de confirmar).
-- name: TotalSubpedido :one
SELECT coalesce(sum(coalesce(precio_acordado, precio_estandar, 0) * cantidad), 0)::bigint
FROM detalle_pedido WHERE pedido_proveedor_id = @pedido_proveedor_id;

-- ---------------------------------------------------------------------------
-- Billetera
-- ---------------------------------------------------------------------------

-- Lotes con saldo, primero los que vencen antes. Se bloquean para que dos
-- pedidos simultáneos no gasten el mismo saldo.
-- name: LotesParaUsar :many
SELECT id, monto_disponible
FROM bonos
WHERE sucursal_id = @sucursal_id AND cliente_id = @cliente_id AND monto_disponible > 0
  AND (vence_en IS NULL OR vence_en > now())
ORDER BY vence_en NULLS LAST, id
FOR UPDATE;

-- name: DescontarLote :exec
UPDATE bonos SET monto_disponible = monto_disponible - @monto WHERE id = @id;

-- name: RegistrarUsoBono :exec
INSERT INTO bono_usos (pedido_proveedor_id, bono_id, monto) VALUES (@pedido_proveedor_id, @bono_id, @monto);

-- Usos aún no devueltos de un subpedido. Se devuelve primero a los lotes que vencen más tarde.
-- name: UsosPendientes :many
SELECT u.id, u.bono_id, (u.monto - u.devuelto)::bigint AS pendiente
FROM bono_usos u
JOIN bonos b ON b.id = u.bono_id
WHERE u.pedido_proveedor_id = @pedido_proveedor_id AND u.monto > u.devuelto
ORDER BY b.vence_en DESC NULLS FIRST, u.id DESC
FOR UPDATE OF u, b;

-- name: MarcarUsoDevuelto :exec
UPDATE bono_usos SET devuelto = devuelto + @monto WHERE id = @id;

-- Un bono que vuelve ya vencido recibe 7 días más (docs/bonos.md).
-- name: ReintegrarLote :exec
UPDATE bonos
SET monto_disponible = monto_disponible + @monto,
    vence_en = CASE WHEN vence_en IS NOT NULL AND vence_en <= now() THEN now() + interval '7 days' ELSE vence_en END
WHERE id = @id;

-- name: CrearBono :one
INSERT INTO bonos (proveedor_id, sucursal_id, cliente_id, pedido_proveedor_id, regla_bono_id, monto_inicial, monto_disponible, vence_en)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, sqlc.narg('pedido_proveedor_id'), sqlc.narg('regla_bono_id'), @monto, @monto, sqlc.narg('vence_en'))
RETURNING id;

-- name: RegistrarMovimientoBilletera :exec
INSERT INTO movimientos_billetera (proveedor_id, sucursal_id, cliente_id, tipo, monto, bono_id, pedido_proveedor_id, usuario_id, nota)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, @tipo, @monto, sqlc.narg('bono_id'), sqlc.narg('pedido_proveedor_id'),
        sqlc.narg('usuario_id'), sqlc.narg('nota'));

-- Saldo de una ferretería por sucursal (la billetera es por sucursal). Los
-- campos proveedor_* son del vendedor, es decir, de la sucursal. Con
-- proveedor_id, solo esa cuenta; con sucursal_ids, solo esas sucursales.
-- name: SaldosCliente :many
SELECT su.proveedor_id, su.id AS sucursal_id, su.slug AS proveedor_slug, su.nombre AS proveedor_nombre,
       coalesce(sum(b.monto_disponible) FILTER (WHERE b.vence_en IS NULL OR b.vence_en > now()), 0)::bigint AS saldo,
       coalesce(sum(b.monto_disponible) FILTER (WHERE b.vence_en > now() AND b.vence_en <= now() + interval '15 days'), 0)::bigint AS por_vencer,
       min(b.vence_en) FILTER (WHERE b.monto_disponible > 0 AND b.vence_en > now())::timestamptz AS proximo_vencimiento
FROM bonos b
JOIN sucursales su ON su.id = b.sucursal_id
WHERE b.cliente_id = @cliente_id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR b.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR b.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
GROUP BY su.id, su.proveedor_id, su.slug, su.nombre
ORDER BY su.nombre;

-- Bonos que la ferretería ganará cuando le entreguen sus pedidos abiertos.
-- El estimado solo usa precios que la ferretería puede ver (acordado, o el
-- estándar si la distribuidora no oculta sus precios).
-- name: BonosPendientesCliente :many
SELECT su.proveedor_id, su.id AS sucursal_id, su.slug AS proveedor_slug, su.nombre AS proveedor_nombre,
       coalesce(sum(floor(coalesce(d.precio_acordado,
                 CASE WHEN su.visibilidad_precios <> 'oculto' THEN d.precio_estandar END) * d.cantidad * d.bono_bp / 10000.0)), 0)::bigint AS estimado,
       count(*) FILTER (WHERE d.precio_acordado IS NULL AND (su.visibilidad_precios = 'oculto' OR d.precio_estandar IS NULL)) AS sin_precio
FROM detalle_pedido d
JOIN pedidos_proveedor pp ON pp.id = d.pedido_proveedor_id
JOIN pedidos p ON p.id = pp.pedido_id
JOIN sucursales su ON su.id = pp.sucursal_id
WHERE p.cliente_id = @cliente_id AND d.bono_bp IS NOT NULL
  AND pp.estado IN ('pendiente', 'en_negociacion', 'confirmado')
GROUP BY su.id, su.proveedor_id, su.slug, su.nombre;

-- name: MovimientosBilletera :many
SELECT m.id, m.tipo, m.monto, m.nota, m.creado_en, su.slug AS proveedor_slug, su.nombre AS proveedor_nombre,
       pp.pedido_id, m.pedido_proveedor_id, b.vence_en
FROM movimientos_billetera m
JOIN sucursales su ON su.id = m.sucursal_id
LEFT JOIN pedidos_proveedor pp ON pp.id = m.pedido_proveedor_id
LEFT JOIN bonos b ON b.id = m.bono_id
WHERE m.cliente_id = @cliente_id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR m.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR m.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY m.creado_en DESC, m.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- Si la ferretería es cliente de la cuenta (en alguna de las sucursales visibles).
-- name: ClienteEsDeProveedor :one
SELECT EXISTS (SELECT 1 FROM proveedor_clientes pc WHERE pc.proveedor_id = @proveedor_id AND pc.cliente_id = @cliente_id
               AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])));

-- Productos visibles en la tienda con lo necesario para saber qué reglas les aplican.
-- name: ProductosParaBono :many
SELECT p.id, p.proveedor_id, p.sucursal_id, p.categoria_id, c.padre_id
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
LEFT JOIN categorias c ON c.id = p.categoria_id
WHERE p.id = ANY(@ids::bigint[]) AND p.activo AND p.bloqueado_en IS NULL;

-- ---------------------------------------------------------------------------
-- Vencimiento y reporte (fase 5)
-- ---------------------------------------------------------------------------

-- Lotes vencidos que aún tienen saldo. SKIP LOCKED: si otra instancia o un
-- pedido los tiene bloqueados, se procesan en la siguiente vuelta.
-- name: LotesPorVencer :many
SELECT id FROM bonos
WHERE monto_disponible > 0 AND vence_en <= now()
ORDER BY vence_en, id
LIMIT @limite
FOR UPDATE SKIP LOCKED;

-- Deja en 0 un lote vencido y devuelve cuánto venció (0 filas si no corresponde).
-- name: VencerLote :one
WITH v AS (
    SELECT l.id AS lote_id, l.monto_disponible FROM bonos l
    WHERE l.id = @id AND l.monto_disponible > 0 AND l.vence_en <= now()
    FOR UPDATE
)
UPDATE bonos b SET monto_disponible = 0
FROM v WHERE b.id = v.lote_id
RETURNING b.proveedor_id, b.sucursal_id, b.cliente_id, v.monto_disponible::bigint AS vencido;

-- Movimientos de la billetera por tipo en un rango. Con proveedor_id, solo esa distribuidora.
-- name: ReporteMovimientosBonos :many
SELECT tipo, coalesce(sum(monto), 0)::bigint AS total, count(*) AS cantidad
FROM movimientos_billetera
WHERE creado_en >= @desde AND creado_en < @hasta
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR movimientos_billetera.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
GROUP BY tipo;

-- Lo que la distribuidora debe hoy a sus clientes en bonos.
-- name: ReporteSaldosBonos :one
SELECT coalesce(sum(monto_disponible) FILTER (WHERE vence_en IS NULL OR vence_en > now()), 0)::bigint AS saldo,
       coalesce(sum(monto_disponible) FILTER (WHERE vence_en > now() AND vence_en <= now() + interval '15 days'), 0)::bigint AS por_vencer,
       count(DISTINCT cliente_id) FILTER (WHERE monto_disponible > 0 AND (vence_en IS NULL OR vence_en > now())) AS clientes
FROM bonos
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR bonos.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]));

-- Saldo reservado en pedidos que aún no se confirman.
-- name: ReporteReservadoBonos :one
SELECT coalesce(sum(bono_usado), 0)::bigint AS reservado
FROM pedidos_proveedor
WHERE bono_aplicado IS NULL AND bono_usado > 0 AND estado IN ('pendiente', 'en_negociacion')
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pedidos_proveedor.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]));

-- Clientes con más saldo.
-- name: ReporteClientesBonos :many
SELECT c.id, c.razon_social, pr.nombre AS proveedor_nombre, su.nombre AS sucursal_nombre,
       sum(b.monto_disponible)::bigint AS saldo,
       min(b.vence_en)::timestamptz AS proximo_vencimiento
FROM bonos b
JOIN clientes c ON c.id = b.cliente_id
JOIN proveedores pr ON pr.id = b.proveedor_id
JOIN sucursales su ON su.id = b.sucursal_id
WHERE b.monto_disponible > 0 AND (b.vence_en IS NULL OR b.vence_en > now())
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR b.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR b.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
GROUP BY c.id, c.razon_social, pr.id, pr.nombre, su.id, su.nombre
ORDER BY saldo DESC, c.id
LIMIT @limite;

-- ---------------------------------------------------------------------------
-- Visibilidad en la tienda (fase 4)
-- ---------------------------------------------------------------------------

-- Productos visibles con bono vigente hoy: primero los que tienen regla propia,
-- luego por porcentaje.
-- name: ProductosConBono :many
SELECT p.id
FROM productos p
JOIN proveedores pr ON pr.id = p.proveedor_id AND pr.estado = 'verificado'
JOIN sucursales su ON su.id = p.sucursal_id AND su.activa
LEFT JOIN categorias c ON c.id = p.categoria_id
JOIN reglas_bono r ON r.sucursal_id = p.sucursal_id AND r.activa
     AND r.vigente_desde <= (now() AT TIME ZONE 'America/Bogota')::date
     AND (r.vigente_hasta IS NULL OR r.vigente_hasta >= (now() AT TIME ZONE 'America/Bogota')::date)
     AND (r.alcance = 'catalogo'
          OR (r.alcance = 'producto' AND r.producto_id = p.id)
          OR (r.alcance = 'categoria' AND (r.categoria_id = p.categoria_id OR r.categoria_id = c.padre_id)))
WHERE p.activo AND p.bloqueado_en IS NULL
GROUP BY p.id
ORDER BY bool_or(r.alcance = 'producto') DESC, max(r.porcentaje_bp) DESC, p.id DESC
LIMIT @limite;
