-- Facturación electrónica (docs/plan-fase6-7-facturacion.md).

-- ---------------------------------------------------------------------------
-- Integraciones: conexiones de Factus
-- ---------------------------------------------------------------------------

-- name: ListarConexionesFactus :many
SELECT c.id, c.nombre, c.version, c.ambiente, c.client_id, c.usuario, c.activa, c.verificada_en, c.ultimo_error,
       c.creado_en, (SELECT count(*) FROM sucursales s WHERE s.conexion_factus_id = c.id)::integer AS sucursales
FROM conexiones_factus c
WHERE c.proveedor_id = @proveedor_id
ORDER BY c.activa DESC, c.nombre;

-- name: ObtenerConexionFactus :one
SELECT id, proveedor_id, nombre, version, ambiente, client_id, client_secret, usuario, password, activa
FROM conexiones_factus
WHERE id = @id AND proveedor_id = @proveedor_id;

-- name: CrearConexionFactus :one
INSERT INTO conexiones_factus (proveedor_id, nombre, version, ambiente, client_id, client_secret, usuario, password, creado_por)
VALUES (@proveedor_id, @nombre, @version, @ambiente, @client_id, @client_secret, @usuario, @password, @creado_por)
RETURNING id;

-- Los secretos solo cambian si llegan (sin ellos se conservan).
-- name: EditarConexionFactus :execrows
UPDATE conexiones_factus
SET nombre = @nombre, version = @version, ambiente = @ambiente, client_id = @client_id, usuario = @usuario,
    client_secret = coalesce(sqlc.narg('client_secret'), client_secret),
    password = coalesce(sqlc.narg('password'), password),
    activa = @activa, actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- name: MarcarConexionFactus :exec
UPDATE conexiones_factus SET verificada_en = sqlc.narg('verificada_en'), ultimo_error = sqlc.narg('ultimo_error')
WHERE id = @id;

-- name: ConfigurarFacturacionSucursal :execrows
UPDATE sucursales
SET conexion_factus_id = sqlc.narg('conexion_id'),
    rango_factura_id = sqlc.narg('rango_factura_id'), rango_factura_prefijo = sqlc.narg('rango_factura_prefijo'),
    rango_nota_credito_id = sqlc.narg('rango_nota_credito_id'), rango_nota_credito_prefijo = sqlc.narg('rango_nota_credito_prefijo'),
    rango_nota_debito_id = sqlc.narg('rango_nota_debito_id'), rango_nota_debito_prefijo = sqlc.narg('rango_nota_debito_prefijo'),
    rango_documento_soporte_id = sqlc.narg('rango_documento_soporte_id'),
    rango_documento_soporte_prefijo = sqlc.narg('rango_documento_soporte_prefijo'),
    rango_nota_ajuste_id = sqlc.narg('rango_nota_ajuste_id'), rango_nota_ajuste_prefijo = sqlc.narg('rango_nota_ajuste_prefijo'),
    actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- name: FacturacionDeSucursales :many
SELECT s.id, s.nombre, s.activa, s.conexion_factus_id, c.nombre AS conexion, c.ambiente,
       s.rango_factura_id, s.rango_factura_prefijo, s.rango_nota_credito_id, s.rango_nota_credito_prefijo,
       s.rango_nota_debito_id, s.rango_nota_debito_prefijo, s.rango_documento_soporte_id, s.rango_documento_soporte_prefijo,
       s.rango_nota_ajuste_id, s.rango_nota_ajuste_prefijo
FROM sucursales s
LEFT JOIN conexiones_factus c ON c.id = s.conexion_factus_id
WHERE s.proveedor_id = @proveedor_id
ORDER BY s.es_principal DESC, s.nombre;

-- Lo que una sucursal necesita para emitir.
-- name: EmisorDeSucursal :one
SELECT s.id, s.proveedor_id, s.conexion_factus_id, s.rango_factura_id, s.rango_nota_credito_id, s.rango_nota_debito_id,
       s.rango_documento_soporte_id, s.rango_nota_ajuste_id, c.ambiente, c.activa AS conexion_activa
FROM sucursales s
LEFT JOIN conexiones_factus c ON c.id = s.conexion_factus_id
WHERE s.id = @id;

-- ---------------------------------------------------------------------------
-- Datos del cliente para facturar
-- ---------------------------------------------------------------------------

-- name: ClienteParaFacturar :one
SELECT c.id, c.razon_social, c.nit, c.dv, c.tipo_documento, c.tipo_persona, c.direccion, c.telefono,
       coalesce(c.email_facturacion, c.email) AS email, c.tributo, c.responsabilidades, c.municipio_codigo
FROM clientes c
WHERE c.id = @id;

-- ---------------------------------------------------------------------------
-- Documentos
-- ---------------------------------------------------------------------------

-- name: CrearDocumento :one
INSERT INTO documentos_electronicos (
    proveedor_id, sucursal_id, conexion_id, ambiente, tipo, referencia, origen, factura_id, concepto, venta_mostrador_id,
    cliente_id, tercero_id, compra_id, cliente, forma_pago, vence_en, pagos, observacion, subtotal, descuento, iva, total,
    retenciones, total_retenciones, creado_por, proximo_intento_en
) VALUES (
    @proveedor_id, @sucursal_id, @conexion_id, @ambiente, @tipo, @referencia, sqlc.narg('origen'), sqlc.narg('factura_id'),
    sqlc.narg('concepto'), sqlc.narg('venta_mostrador_id'), sqlc.narg('cliente_id'), sqlc.narg('tercero_id'), sqlc.narg('compra_id'),
    @cliente, @forma_pago, sqlc.narg('vence_en'), @pagos, sqlc.narg('observacion'), @subtotal, @descuento, @iva, @total,
    @retenciones, @total_retenciones, @creado_por, now() + interval '2 minutes'
)
RETURNING id;

-- name: CrearDetalleDocumento :one
INSERT INTO detalle_documento_electronico (
    documento_id, detalle_pedido_id, detalle_venta_mostrador_id, detalle_factura_id, producto_id,
    codigo, nombre, unidad_dian, cantidad, precio, descuento, iva_pct, base, iva, total
) VALUES (
    @documento_id, sqlc.narg('detalle_pedido_id'), sqlc.narg('detalle_venta_mostrador_id'), sqlc.narg('detalle_factura_id'),
    sqlc.narg('producto_id'), @codigo, @nombre, @unidad_dian, @cantidad, @precio, @descuento, @iva_pct, @base, @iva, @total
)
RETURNING id;

-- name: AsociarSubpedido :exec
INSERT INTO documento_subpedidos (documento_id, subpedido_id) VALUES (@documento_id, @subpedido_id)
ON CONFLICT DO NOTHING;

-- El documento bloqueado para enviarlo: dos envíos a la vez no se pisan (el
-- trabajo de reintentos se salta el que otro está enviando).
-- name: DocumentoParaEnviar :one
SELECT d.id, d.proveedor_id, d.sucursal_id, d.conexion_id, d.ambiente, d.tipo, d.referencia, d.estado, d.origen,
       d.factura_id, d.concepto, d.venta_mostrador_id, d.cliente_id, d.tercero_id, d.compra_id, d.cliente, d.forma_pago,
       d.vence_en, d.pagos, d.observacion, d.total, d.retenciones, d.intentos, d.creado_por,
       f.numero AS factura_numero,
       coalesce(CASE d.tipo WHEN 'factura' THEN s.rango_factura_id WHEN 'nota_credito' THEN s.rango_nota_credito_id
                   WHEN 'nota_debito' THEN s.rango_nota_debito_id WHEN 'documento_soporte' THEN s.rango_documento_soporte_id
                   ELSE s.rango_nota_ajuste_id END, 0)::integer AS rango_id
FROM documentos_electronicos d
JOIN sucursales s ON s.id = d.sucursal_id
LEFT JOIN documentos_electronicos f ON f.id = d.factura_id
WHERE d.id = @id
FOR UPDATE OF d SKIP LOCKED;

-- name: MarcarDocumentoValidado :exec
UPDATE documentos_electronicos
SET estado = 'validada', numero = @numero, cufe = @cufe, qr = sqlc.narg('qr'), url_publica = sqlc.narg('url_publica'),
    total_factus = sqlc.narg('total_factus'), errores_dian = sqlc.narg('errores_dian'), validado_en = now(),
    ultimo_error = NULL, intentos = intentos + 1, proximo_intento_en = NULL
WHERE id = @id;

-- name: MarcarDocumentoRechazado :exec
UPDATE documentos_electronicos
SET estado = 'rechazada', ultimo_error = @ultimo_error, errores_dian = sqlc.narg('errores_dian'),
    intentos = intentos + 1, proximo_intento_en = NULL
WHERE id = @id;

-- Factus no respondió: queda enviando y el trabajo lo reintenta (cada vez más espaciado).
-- name: MarcarDocumentoReintento :exec
UPDATE documentos_electronicos
SET estado = 'enviando', ultimo_error = @ultimo_error, intentos = intentos + 1,
    proximo_intento_en = now() + least(interval '1 minute' * power(2, least(intentos, 6)), interval '1 hour')
WHERE id = @id;

-- name: ReenviarDocumento :exec
UPDATE documentos_electronicos SET estado = 'enviando', proximo_intento_en = now() + interval '2 minutes'
WHERE id = @id AND estado = 'rechazada';

-- name: DescartarDocumento :exec
UPDATE documentos_electronicos SET estado = 'descartada', proximo_intento_en = NULL
WHERE id = @id AND estado = 'rechazada';

-- name: DocumentosPorReintentar :many
SELECT id FROM documentos_electronicos
WHERE estado = 'enviando' AND proximo_intento_en <= now()
ORDER BY proximo_intento_en
LIMIT 20;

-- name: GuardarArchivosDocumento :exec
UPDATE documentos_electronicos SET pdf = coalesce(sqlc.narg('pdf'), pdf), xml = coalesce(sqlc.narg('xml'), xml)
WHERE id = @id;

-- name: ObtenerDocumento :one
SELECT d.id, d.proveedor_id, d.sucursal_id, s.nombre AS sucursal, d.conexion_id, d.ambiente, d.tipo, d.referencia, d.estado, d.origen,
       d.factura_id, f.numero AS factura_numero, d.concepto, d.venta_mostrador_id, d.cliente_id, d.tercero_id, d.compra_id,
       d.cliente, d.forma_pago, d.vence_en, d.pagos, d.observacion, d.subtotal, d.descuento, d.iva, d.total, d.total_factus,
       d.retenciones, d.total_retenciones,
       d.numero, d.cufe, d.qr, d.url_publica, d.validado_en, d.errores_dian, d.ultimo_error, d.intentos,
       (d.pdf IS NOT NULL)::boolean AS con_pdf, (d.xml IS NOT NULL)::boolean AS con_xml, d.pdf, d.xml,
       d.creado_en, u.nombre AS creado_por
FROM documentos_electronicos d
JOIN sucursales s ON s.id = d.sucursal_id
JOIN usuarios u ON u.id = d.creado_por
LEFT JOIN documentos_electronicos f ON f.id = d.factura_id
WHERE d.id = @id;

-- name: LineasDocumento :many
SELECT l.id, l.detalle_pedido_id, l.detalle_venta_mostrador_id, l.detalle_factura_id, l.producto_id, l.codigo, l.nombre,
       l.unidad_dian, l.cantidad, l.precio, l.descuento, l.iva_pct, l.base, l.iva, l.total,
       -- Lo ya corregido por notas crédito (enviando o validadas) de esta línea.
       coalesce((SELECT sum(n.cantidad) FROM detalle_documento_electronico n
                 JOIN documentos_electronicos nd ON nd.id = n.documento_id
                 WHERE n.detalle_factura_id = l.id AND nd.tipo IN ('nota_credito', 'nota_ajuste')
                   AND nd.concepto IN (1, 2) AND nd.estado IN ('enviando', 'validada')), 0)::integer AS devuelto
FROM detalle_documento_electronico l
WHERE l.documento_id = @documento_id
ORDER BY l.id;

-- name: SubpedidosDeDocumento :many
SELECT ds.subpedido_id, pp.pedido_id
FROM documento_subpedidos ds JOIN pedidos_proveedor pp ON pp.id = ds.subpedido_id
WHERE ds.documento_id = @documento_id
ORDER BY ds.subpedido_id;

-- name: NotasDeFactura :many
SELECT id, tipo, estado, concepto, numero, total, creado_en FROM documentos_electronicos
WHERE factura_id = @factura_id ORDER BY id;

-- name: ListarDocumentos :many
SELECT d.id, d.sucursal_id, s.nombre AS sucursal, d.ambiente, d.tipo, d.estado, d.origen, d.numero,
       (d.cliente ->> 'razon_social')::text AS cliente, d.total, d.creado_en, f.numero AS factura_numero,
       -- Ventas de mostrador facturadas con devoluciones que esperan su nota crédito (D8).
       EXISTS (SELECT 1 FROM devoluciones_mostrador dm JOIN ventas_mostrador v ON v.id = dm.venta_id
               WHERE v.factura_id = d.id AND dm.requiere_nota AND dm.nota_credito_id IS NULL)::boolean AS aviso_devolucion,
       count(*) OVER ()::integer AS total_filas
FROM documentos_electronicos d
JOIN sucursales s ON s.id = d.sucursal_id
LEFT JOIN documentos_electronicos f ON f.id = d.factura_id
WHERE d.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR d.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('tipo')::text IS NULL OR d.tipo = sqlc.narg('tipo'))
  AND (sqlc.narg('estado')::text IS NULL OR d.estado = sqlc.narg('estado'))
  AND (sqlc.narg('cliente_id')::bigint IS NULL OR d.cliente_id = sqlc.narg('cliente_id'))
  AND (sqlc.narg('q')::text IS NULL OR d.numero ILIKE '%' || sqlc.narg('q') || '%'
       OR d.cliente ->> 'razon_social' ILIKE '%' || sqlc.narg('q') || '%')
  AND (sqlc.narg('ambiente')::text IS NULL OR d.ambiente = sqlc.narg('ambiente'))
  AND (sqlc.narg('desde')::date IS NULL OR (d.creado_en AT TIME ZONE 'America/Bogota')::date >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::date IS NULL OR (d.creado_en AT TIME ZONE 'America/Bogota')::date <= sqlc.narg('hasta'))
ORDER BY d.creado_en DESC, d.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- Facturas de un subpedido (para el pedido en el panel y en la tienda).
-- name: FacturasDeSubpedidos :many
SELECT ds.subpedido_id, d.id, d.numero, d.estado, d.ambiente, d.total, d.creado_en, (d.pdf IS NOT NULL)::boolean AS con_pdf
FROM documento_subpedidos ds JOIN documentos_electronicos d ON d.id = ds.documento_id
WHERE ds.subpedido_id = ANY(@ids::bigint[]) AND d.estado <> 'descartada'
ORDER BY d.id;

-- ---------------------------------------------------------------------------
-- Pedidos por facturar (D7)
-- ---------------------------------------------------------------------------

-- Líneas de subpedidos confirmados o entregados con lo pendiente por facturar.
-- name: LineasPorFacturar :many
SELECT d.id AS detalle_id, d.pedido_proveedor_id AS subpedido_id, pp.pedido_id, pp.estado, pp.sucursal_id, pp.forma_pago,
       p.cliente_id, c.razon_social AS cliente, d.producto_id, d.sku, d.nombre, d.cantidad,
       coalesce(d.precio_acordado, d.precio_estandar)::bigint AS precio, d.iva_pct, pr.unidad_dian,
       coalesce((SELECT sum(l.cantidad) FROM detalle_documento_electronico l
                 JOIN documentos_electronicos de ON de.id = l.documento_id
                 WHERE l.detalle_pedido_id = d.id AND de.tipo = 'factura' AND de.estado IN ('enviando', 'validada')), 0)::integer AS facturado
FROM detalle_pedido d
JOIN pedidos_proveedor pp ON pp.id = d.pedido_proveedor_id
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
JOIN productos pr ON pr.id = d.producto_id
WHERE pp.proveedor_id = @proveedor_id AND pp.estado IN ('confirmado', 'entregado')
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('cliente_id')::bigint IS NULL OR p.cliente_id = sqlc.narg('cliente_id'))
  AND (sqlc.narg('subpedido_ids')::bigint[] IS NULL OR pp.id = ANY(sqlc.narg('subpedido_ids')::bigint[]))
  AND (sqlc.narg('detalle_ids')::bigint[] IS NULL OR d.id = ANY(sqlc.narg('detalle_ids')::bigint[]))
ORDER BY pp.id DESC, d.id
LIMIT 1000;

-- Bloquea los subpedidos que se van a facturar: dos facturas a la vez no
-- superan lo pendiente.
-- name: BloquearSubpedidos :exec
SELECT id FROM pedidos_proveedor WHERE id = ANY(@ids::bigint[]) ORDER BY id FOR UPDATE;

-- name: BonoDeSubpedidos :many
SELECT id, coalesce(bono_aplicado, 0)::bigint AS bono_aplicado, bono_ganado FROM pedidos_proveedor
WHERE id = ANY(@ids::bigint[]);

-- name: LineasDeSubpedidosParaTotales :many
SELECT d.id, d.pedido_proveedor_id, d.cantidad, coalesce(d.precio_acordado, d.precio_estandar)::bigint AS precio, d.iva_pct
FROM detalle_pedido d WHERE d.pedido_proveedor_id = ANY(@ids::bigint[])
ORDER BY d.pedido_proveedor_id, d.id;

-- ---------------------------------------------------------------------------
-- Mostrador
-- ---------------------------------------------------------------------------

-- name: VentaParaFacturar :one
SELECT v.id, v.proveedor_id, v.sucursal_id, v.cliente_id, v.prefijo, v.numero, v.anulada_en, v.factura_id
FROM ventas_mostrador v WHERE v.id = @id
FOR UPDATE;

-- name: FijarFacturaVenta :exec
UPDATE ventas_mostrador SET factura_id = sqlc.narg('factura_id'), cliente_id = coalesce(sqlc.narg('cliente_id'), cliente_id)
WHERE id = @id;

-- name: LineasVentaParaFacturar :many
SELECT d.id, d.producto_id, d.sku, d.nombre, d.cantidad, d.precio, d.iva_pct, pr.unidad_dian,
       coalesce((SELECT sum(dd.cantidad) FROM detalle_devolucion_mostrador dd WHERE dd.detalle_id = d.id), 0)::integer AS devuelto
FROM detalle_venta_mostrador d JOIN productos pr ON pr.id = d.producto_id
WHERE d.venta_id = @venta_id ORDER BY d.id;

-- name: PagosVentaParaFacturar :many
SELECT medio, valor FROM movimientos_caja WHERE venta_id = @venta_id AND origen = 'venta' ORDER BY id;

-- Al devolver en el mostrador una venta facturada: espera su nota crédito (D8).
-- name: MarcarDevolucionRequiereNota :exec
UPDATE devoluciones_mostrador SET requiere_nota = true WHERE id = @id;

-- name: DevolucionesSinNota :many
SELECT dm.id, dm.total, dm.motivo, dm.creado_en FROM devoluciones_mostrador dm
JOIN ventas_mostrador v ON v.id = dm.venta_id
WHERE v.factura_id = @factura_id AND dm.requiere_nota AND dm.nota_credito_id IS NULL
ORDER BY dm.id;

-- name: CubrirDevolucionesConNota :exec
UPDATE devoluciones_mostrador SET nota_credito_id = @nota_id
WHERE id = ANY(@ids::bigint[]) AND nota_credito_id IS NULL;

-- ---------------------------------------------------------------------------
-- Factura directa: productos de la sucursal
-- ---------------------------------------------------------------------------

-- name: ProductosParaFactura :many
SELECT p.id, p.sku, p.nombre, p.precio, p.iva_pct, p.unidad_dian, p.stock
FROM productos p
WHERE p.id = ANY(@ids::bigint[]) AND p.sucursal_id = @sucursal_id AND p.proveedor_id = @proveedor_id
  AND p.activo AND p.bloqueado_en IS NULL
ORDER BY p.id
FOR UPDATE;

-- name: MoverStockDocumento :one
UPDATE productos SET stock = stock + @cantidad, actualizado_en = now() WHERE id = @id RETURNING stock;

-- name: CrearMovimientoStockDocumento :exec
INSERT INTO movimientos_stock (producto_id, cantidad, motivo, usuario_id, nota, stock_resultante)
VALUES (@producto_id, @cantidad, @motivo, @usuario_id, @nota, @stock_resultante);

-- ---------------------------------------------------------------------------
-- Cartera (D8b, D11, D12)
-- ---------------------------------------------------------------------------

-- La cuenta por cobrar de un subpedido (a crédito) con su saldo.
-- name: CuentaParaNota :one
SELECT c.id, c.cliente_id, c.anulada_en,
       (c.total + coalesce((SELECT sum(m.monto) FROM movimientos_cartera m WHERE m.cuenta_id = c.id), 0))::bigint AS saldo
FROM cuentas_por_cobrar c
WHERE (c.pedido_proveedor_id = sqlc.narg('subpedido_id') OR c.documento_id = sqlc.narg('documento_id'))
  AND c.anulada_en IS NULL
LIMIT 1;

-- name: CrearCuentaDocumento :one
INSERT INTO cuentas_por_cobrar (proveedor_id, sucursal_id, cliente_id, origen, documento_id, numero_externo, fecha,
                                plazo_dias, entregado_en, vence_en, subtotal, descuento, iva, total, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, @origen, @documento_id, @numero, @fecha, @plazo_dias, @fecha,
        sqlc.arg('fecha')::date + sqlc.arg('plazo_dias')::integer, @subtotal, @descuento, @iva, @total, @creado_por)
RETURNING id;

-- name: CrearMovimientoCarteraNota :exec
INSERT INTO movimientos_cartera (cuenta_id, tipo, monto, documento_id, creado_por)
VALUES (@cuenta_id, @tipo, @monto, @documento_id, @creado_por);

-- name: CrearSaldoFavorNota :exec
INSERT INTO movimientos_saldo_favor (proveedor_id, sucursal_id, cliente_id, tipo, monto, documento_id, nota, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, 'nota_credito', @monto, @documento_id, @nota, @creado_por);

-- name: PlazoCliente :one
SELECT coalesce(pc.plazo_dias, s.plazo_credito_defecto)::integer AS plazo
FROM sucursales s
LEFT JOIN proveedor_clientes pc ON pc.sucursal_id = s.id AND pc.cliente_id = @cliente_id
WHERE s.id = @sucursal_id;

-- ---------------------------------------------------------------------------
-- Bono de lo devuelto (D11)
-- ---------------------------------------------------------------------------

-- Lotes ganados con el subpedido que aún tienen saldo.
-- name: LotesDeSubpedido :many
SELECT id, monto_disponible FROM bonos
WHERE pedido_proveedor_id = @subpedido_id AND monto_disponible > 0
ORDER BY id
FOR UPDATE;

-- name: ReducirLote :exec
UPDATE bonos SET monto_disponible = monto_disponible - @monto WHERE id = @id;

-- name: SubpedidoDeDetalle :one
SELECT pp.id, pp.proveedor_id, pp.sucursal_id, p.cliente_id, coalesce(pp.bono_ganado, 0)::bigint AS bono_ganado
FROM detalle_pedido d JOIN pedidos_proveedor pp ON pp.id = d.pedido_proveedor_id JOIN pedidos p ON p.id = pp.pedido_id
WHERE d.id = @id;

-- Base sin IVA de un subpedido (para el bono proporcional de lo devuelto).
-- name: BaseSubpedido :one
SELECT coalesce(sum(coalesce(d.precio_acordado, d.precio_estandar, 0) * d.cantidad), 0)::bigint
FROM detalle_pedido d WHERE d.pedido_proveedor_id = @id;

-- Al reintentar una rechazada: los datos fiscales corregidos del cliente.
-- name: ActualizarClienteDocumento :exec
UPDATE documentos_electronicos SET cliente = @cliente WHERE id = @id AND estado = 'rechazada';

-- name: CobrosDeDocumento :many
SELECT medio, cuenta_bancaria_id, valor FROM movimientos_caja
WHERE documento_id = @documento_id AND origen = 'cobro_factura' ORDER BY id;

-- name: ListarUnidadesDian :many
SELECT codigo, nombre FROM unidades_dian ORDER BY (codigo = '94') DESC, nombre;
