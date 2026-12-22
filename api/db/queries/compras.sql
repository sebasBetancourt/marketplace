-- Compras, terceros y vendedores (docs/plan-fase8-9-compras-informes.md).

-- ---------------------------------------------------------------------------
-- Terceros (D6)
-- ---------------------------------------------------------------------------

-- name: ListarTerceros :many
SELECT t.id, t.tipo_persona, t.tipo_documento, t.numero, t.dv, t.razon_social, t.nombre_comercial, t.direccion,
       t.municipio_codigo, m.nombre AS municipio, t.email, t.telefono, t.responsable_iva, t.activo,
       count(*) OVER ()::integer AS total_filas
FROM terceros t
LEFT JOIN municipios m ON m.codigo = t.municipio_codigo
WHERE t.proveedor_id = @proveedor_id
  AND (sqlc.narg('activo')::boolean IS NULL OR t.activo = sqlc.narg('activo'))
  AND (sqlc.narg('q')::text IS NULL OR t.razon_social ILIKE '%' || sqlc.narg('q') || '%'
       OR t.nombre_comercial ILIKE '%' || sqlc.narg('q') || '%' OR t.numero ILIKE sqlc.narg('q') || '%')
ORDER BY t.razon_social, t.id
LIMIT @limite OFFSET @desplazamiento;

-- name: ObtenerTercero :one
SELECT t.id, t.proveedor_id, t.tipo_persona, t.tipo_documento, t.numero, t.dv, t.razon_social, t.nombre_comercial,
       t.direccion, t.municipio_codigo, m.nombre AS municipio, t.email, t.telefono, t.responsable_iva, t.activo, t.creado_en
FROM terceros t
LEFT JOIN municipios m ON m.codigo = t.municipio_codigo
WHERE t.id = @id AND t.proveedor_id = @proveedor_id;

-- name: CrearTercero :one
INSERT INTO terceros (
    proveedor_id, tipo_persona, tipo_documento, numero, dv, razon_social, nombre_comercial, direccion,
    municipio_codigo, email, telefono, responsable_iva, creado_por
) VALUES (
    @proveedor_id, @tipo_persona, @tipo_documento, @numero, sqlc.narg('dv'), @razon_social, sqlc.narg('nombre_comercial'),
    @direccion, sqlc.narg('municipio_codigo'), sqlc.narg('email'), sqlc.narg('telefono'), @responsable_iva, @creado_por
)
RETURNING id;

-- name: EditarTercero :execrows
UPDATE terceros
SET tipo_persona = @tipo_persona, tipo_documento = @tipo_documento, numero = @numero, dv = sqlc.narg('dv'),
    razon_social = @razon_social, nombre_comercial = sqlc.narg('nombre_comercial'), direccion = @direccion,
    municipio_codigo = sqlc.narg('municipio_codigo'), email = sqlc.narg('email'), telefono = sqlc.narg('telefono'),
    responsable_iva = @responsable_iva, activo = @activo, actualizado_en = now()
WHERE id = @id AND proveedor_id = @proveedor_id;

-- ---------------------------------------------------------------------------
-- Vendedores
-- ---------------------------------------------------------------------------

-- name: ListarVendedores :many
SELECT v.id, v.nombre, v.telefono, v.usuario_id, u.nombre AS usuario, v.activo,
       (SELECT count(*) FROM proveedor_clientes pc WHERE pc.vendedor_id = v.id)::integer AS clientes
FROM vendedores v
LEFT JOIN usuarios u ON u.id = v.usuario_id
WHERE v.proveedor_id = @proveedor_id
ORDER BY v.activo DESC, v.nombre;

-- name: CrearVendedor :one
INSERT INTO vendedores (proveedor_id, nombre, telefono, usuario_id)
VALUES (@proveedor_id, @nombre, sqlc.narg('telefono'), sqlc.narg('usuario_id'))
RETURNING id;

-- name: EditarVendedor :execrows
UPDATE vendedores SET nombre = @nombre, telefono = sqlc.narg('telefono'), usuario_id = sqlc.narg('usuario_id'), activo = @activo
WHERE id = @id AND proveedor_id = @proveedor_id;

-- Un usuario del equipo de la cuenta (para enlazarlo a un vendedor).
-- name: UsuarioDeCuenta :one
SELECT EXISTS (SELECT 1 FROM usuarios WHERE id = @id AND proveedor_id = @proveedor_id)::boolean;

-- name: VendedorActivo :one
SELECT EXISTS (SELECT 1 FROM vendedores WHERE id = @id AND proveedor_id = @proveedor_id AND activo)::boolean;

-- name: AsignarVendedorCliente :execrows
UPDATE proveedor_clientes SET vendedor_id = sqlc.narg('vendedor_id')
WHERE cliente_id = @cliente_id AND sucursal_id = @sucursal_id AND proveedor_id = @proveedor_id;

-- A quién se le atribuye una venta: el vendedor asignado al cliente en la
-- sucursal o, si no tiene, el vendedor enlazado a quien la confirma o la hace.
-- name: VendedorParaVenta :one
SELECT coalesce(
    (SELECT pc.vendedor_id FROM proveedor_clientes pc
     JOIN vendedores v ON v.id = pc.vendedor_id AND v.activo
     WHERE pc.cliente_id = sqlc.narg('cliente_id') AND pc.sucursal_id = @sucursal_id),
    (SELECT v.id FROM vendedores v WHERE v.usuario_id = @usuario_id AND v.proveedor_id = @proveedor_id AND v.activo),
    0  -- sin vendedor
)::bigint AS vendedor_id;

-- name: FijarVendedorSubpedido :exec
UPDATE pedidos_proveedor SET vendedor_id = sqlc.narg('vendedor_id') WHERE id = @id;

-- name: FijarVendedorVenta :exec
UPDATE ventas_mostrador SET vendedor_id = sqlc.narg('vendedor_id') WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Compras (D2, D3, D4)
-- ---------------------------------------------------------------------------

-- name: ProductosParaCompra :many
SELECT p.id, p.sku, p.nombre, p.unidad_dian, p.iva_pct, p.stock, p.costo_promedio
FROM productos p
WHERE p.id = ANY(@ids::bigint[]) AND p.sucursal_id = @sucursal_id AND p.proveedor_id = @proveedor_id AND p.activo
ORDER BY p.id
FOR UPDATE;

-- name: CategoriasDeCompra :many
SELECT id, nombre FROM categorias_egreso
WHERE id = ANY(@ids::bigint[]) AND proveedor_id = @proveedor_id AND activa;

-- La categoría del egreso de una compra de mercancía (de partida desde la 00014).
-- name: CategoriaPorNombre :one
SELECT id FROM categorias_egreso WHERE proveedor_id = @proveedor_id AND lower(nombre) = lower(@nombre::text) LIMIT 1;

-- name: CrearCategoriaCompra :one
INSERT INTO categorias_egreso (proveedor_id, nombre) VALUES (@proveedor_id, @nombre) RETURNING id;

-- name: CrearCompra :one
INSERT INTO compras (
    proveedor_id, sucursal_id, tercero_id, fecha, soporte, numero_factura_proveedor, adjunto, medio, cuenta_bancaria_id,
    retenciones, subtotal, descuento, iva, total_retenciones, total, observacion, creado_por
) VALUES (
    @proveedor_id, @sucursal_id, @tercero_id, @fecha, @soporte, sqlc.narg('numero_factura_proveedor'), sqlc.narg('adjunto'),
    @medio, sqlc.narg('cuenta_bancaria_id'), @retenciones, @subtotal, @descuento, @iva, @total_retenciones, @total,
    sqlc.narg('observacion'), @creado_por
)
RETURNING id;

-- name: CrearDetalleCompra :one
INSERT INTO detalle_compra (
    compra_id, producto_id, categoria_id, deducible, codigo, nombre, unidad_dian, cantidad, precio, iva_pct, base, iva,
    retenciones, total
) VALUES (
    @compra_id, sqlc.narg('producto_id'), sqlc.narg('categoria_id'), @deducible, @codigo, @nombre, @unidad_dian, @cantidad,
    @precio, @iva_pct, @base, @iva, @retenciones, @total
)
RETURNING id;

-- name: FijarEgresoCompra :exec
UPDATE compras SET egreso_id = @egreso_id WHERE id = @id;

-- name: FijarDocumentoCompra :exec
UPDATE compras SET documento_id = @documento_id WHERE id = @id;

-- name: CrearEgresoCompra :one
INSERT INTO egresos (
    proveedor_id, sucursal_id, fecha, valor, medio, cuenta_bancaria_id, categoria_id, deducible,
    beneficiario, beneficiario_documento, concepto, compra_id, creado_por
) VALUES (
    @proveedor_id, @sucursal_id, @fecha, @valor, @medio, sqlc.narg('cuenta_bancaria_id'), @categoria_id, @deducible,
    @beneficiario, sqlc.narg('beneficiario_documento'), @concepto, @compra_id, @creado_por
)
RETURNING id;

-- name: EntrarStockCompra :one
UPDATE productos SET stock = stock + @cantidad, costo_promedio = sqlc.narg('costo_promedio'), actualizado_en = now()
WHERE id = @id RETURNING stock;

-- name: CrearMovimientoStockCompra :exec
INSERT INTO movimientos_stock (producto_id, cantidad, motivo, usuario_id, nota, costo_unitario, stock_resultante, compra_id)
VALUES (@producto_id, @cantidad, @motivo, @usuario_id, @nota, sqlc.narg('costo_unitario'), @stock_resultante, @compra_id);

-- name: ObtenerCompra :one
SELECT c.id, c.proveedor_id, c.sucursal_id, s.nombre AS sucursal, c.tercero_id, t.razon_social AS tercero,
       t.tipo_documento AS tercero_tipo_documento, t.numero AS tercero_numero, t.dv AS tercero_dv,
       c.fecha, c.soporte, c.numero_factura_proveedor, c.adjunto, c.documento_id, d.numero AS documento_numero,
       d.estado AS documento_estado, d.ambiente AS documento_ambiente, c.forma_pago, c.medio, c.cuenta_bancaria_id,
       cb.banco AS cuenta_banco, cb.numero AS cuenta_numero, c.egreso_id, c.retenciones, c.subtotal, c.descuento, c.iva,
       c.total_retenciones, c.total, c.observacion, c.anulada_en, c.motivo_anulacion, c.creado_en, u.nombre AS creado_por
FROM compras c
JOIN sucursales s ON s.id = c.sucursal_id
JOIN terceros t ON t.id = c.tercero_id
JOIN usuarios u ON u.id = c.creado_por
LEFT JOIN documentos_electronicos d ON d.id = c.documento_id
LEFT JOIN cuentas_bancarias cb ON cb.id = c.cuenta_bancaria_id
WHERE c.id = @id;

-- name: LineasCompra :many
SELECT l.id, l.producto_id, l.categoria_id, ce.nombre AS categoria, l.deducible, l.codigo, l.nombre, l.unidad_dian,
       l.cantidad, l.precio, l.iva_pct, l.base, l.iva, l.retenciones, l.total
FROM detalle_compra l
LEFT JOIN categorias_egreso ce ON ce.id = l.categoria_id
WHERE l.compra_id = @compra_id
ORDER BY l.id;

-- name: ListarCompras :many
SELECT c.id, c.sucursal_id, s.nombre AS sucursal, c.fecha, t.razon_social AS tercero, c.soporte, c.numero_factura_proveedor,
       d.numero AS documento_numero, d.estado AS documento_estado, d.ambiente AS documento_ambiente, c.medio, c.total,
       c.total_retenciones, c.anulada_en, count(*) OVER ()::integer AS total_filas
FROM compras c
JOIN sucursales s ON s.id = c.sucursal_id
JOIN terceros t ON t.id = c.tercero_id
LEFT JOIN documentos_electronicos d ON d.id = c.documento_id
WHERE c.proveedor_id = @proveedor_id
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR c.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('soporte')::text IS NULL OR c.soporte = sqlc.narg('soporte'))
  AND (sqlc.narg('tercero_id')::bigint IS NULL OR c.tercero_id = sqlc.narg('tercero_id'))
  AND (sqlc.narg('desde')::date IS NULL OR c.fecha >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::date IS NULL OR c.fecha <= sqlc.narg('hasta'))
  AND (sqlc.narg('q')::text IS NULL OR t.razon_social ILIKE '%' || sqlc.narg('q') || '%'
       OR c.numero_factura_proveedor ILIKE '%' || sqlc.narg('q') || '%' OR d.numero ILIKE '%' || sqlc.narg('q') || '%')
ORDER BY c.fecha DESC, c.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: CompraParaAnular :one
SELECT c.id, c.proveedor_id, c.sucursal_id, c.soporte, c.documento_id, d.estado AS documento_estado, c.egreso_id, c.anulada_en
FROM compras c
LEFT JOIN documentos_electronicos d ON d.id = c.documento_id
WHERE c.id = @id
FOR UPDATE OF c;

-- name: AnularCompra :exec
UPDATE compras SET anulada_en = now(), anulada_por = @usuario_id, motivo_anulacion = @motivo
WHERE id = @id AND anulada_en IS NULL;

-- El egreso de una compra, para anularlo con ella.
-- name: EgresoDeCompra :one
SELECT id, valor, medio, cuenta_bancaria_id, anulado_en FROM egresos WHERE id = @id FOR UPDATE;

-- name: AnularEgresoCompra :exec
UPDATE egresos SET anulado_en = now(), anulado_por = @usuario_id, motivo_anulacion = @motivo
WHERE id = @id AND anulado_en IS NULL;

-- Lo que una compra metió al inventario (para revertirlo).
-- name: EntradasDeCompra :many
SELECT producto_id, sum(cantidad)::integer AS cantidad
FROM movimientos_stock
WHERE compra_id = @compra_id
GROUP BY producto_id
HAVING sum(cantidad) <> 0
ORDER BY producto_id;

-- name: StockDeProducto :one
SELECT stock FROM productos WHERE id = @id FOR UPDATE;

-- Lo que devolvió el vendedor por una nota de ajuste (para revertirlo si se descarta).
-- name: ReintegrosDeDocumento :many
SELECT medio, cuenta_bancaria_id, valor FROM movimientos_caja
WHERE documento_id = @documento_id AND origen = 'reintegro_compra' ORDER BY id;

-- name: TerceroDeDocumento :one
SELECT t.id, t.tipo_persona, t.tipo_documento, t.numero, t.dv, t.razon_social, t.direccion, t.municipio_codigo, t.email, t.telefono
FROM terceros t WHERE t.id = @id;
