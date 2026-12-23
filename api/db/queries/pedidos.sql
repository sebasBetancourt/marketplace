-- Pedidos. Un pedido de la ferretería se divide en un subpedido por sucursal
-- (pedidos_proveedor) y el estado vive en el subpedido. La ferretería solo ve
-- lo suyo (cliente_id de la sesión) y cada cuenta solo sus subpedidos
-- (proveedor_id de la sesión), y dentro de ella las sucursales del usuario.

-- ---------------------------------------------------------------------------
-- Enviar el pedido (desde el carrito)
-- ---------------------------------------------------------------------------

-- Bloquea el carrito: un segundo envío simultáneo espera y lo encuentra vacío.
-- name: CarritoParaPedido :many
SELECT ci.producto_id, ci.cantidad, p.proveedor_id, p.sucursal_id,
       su.slug AS proveedor_slug, su.nombre AS proveedor_nombre, su.visibilidad_precios,
       p.sku, p.nombre, p.unidad_venta,
       p.precio, p.iva_pct, p.categoria_id, c.padre_id AS categoria_padre_id,
       (p.activo AND p.bloqueado_en IS NULL AND pr.estado = 'verificado' AND su.activa)::boolean AS disponible
FROM carrito_items ci
JOIN productos p ON p.id = ci.producto_id
JOIN proveedores pr ON pr.id = p.proveedor_id
JOIN sucursales su ON su.id = p.sucursal_id
LEFT JOIN categorias c ON c.id = p.categoria_id
WHERE ci.cliente_id = @cliente_id
ORDER BY p.sucursal_id, ci.agregado_en, ci.producto_id
FOR UPDATE OF ci;

-- name: DatosEntregaCliente :one
SELECT razon_social, ciudad, direccion FROM clientes WHERE id = @id;

-- name: CrearPedido :one
INSERT INTO pedidos (cliente_id, usuario_id, direccion_entrega, notas)
VALUES (@cliente_id, @usuario_id, @direccion_entrega, sqlc.narg('notas'))
RETURNING id;

-- name: CrearSubpedido :one
INSERT INTO pedidos_proveedor (pedido_id, proveedor_id, sucursal_id)
VALUES (@pedido_id, @proveedor_id, @sucursal_id) RETURNING id;

-- name: CrearDetallePedido :exec
INSERT INTO detalle_pedido (pedido_proveedor_id, producto_id, sku, nombre, unidad_venta, cantidad, precio_estandar, iva_pct,
                            bono_regla_id, bono_bp)
VALUES (@pedido_proveedor_id, @producto_id, @sku, @nombre, @unidad_venta, @cantidad, sqlc.narg('precio_estandar'), @iva_pct,
        sqlc.narg('bono_regla_id'), sqlc.narg('bono_bp'));

-- name: RegistrarEventoPedido :exec
INSERT INTO pedido_eventos (pedido_proveedor_id, estado_anterior, estado_nuevo, usuario_id, nota)
VALUES (@pedido_proveedor_id, sqlc.narg('estado_anterior'), @estado_nuevo, sqlc.narg('usuario_id'), sqlc.narg('nota'));

-- La ferretería queda en "Mis clientes" de la sucursal.
-- name: VincularClienteProveedor :exec
INSERT INTO proveedor_clientes (proveedor_id, sucursal_id, cliente_id, origen, creado_por)
VALUES (@proveedor_id, @sucursal_id, @cliente_id, @origen, sqlc.narg('creado_por'))
ON CONFLICT (sucursal_id, cliente_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- "Mis pedidos" de la ferretería
-- ---------------------------------------------------------------------------

-- name: ListarPedidosCliente :many
SELECT id, creado_en FROM pedidos
WHERE cliente_id = @cliente_id
ORDER BY creado_en DESC, id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarPedidosCliente :one
SELECT count(*) FROM pedidos WHERE cliente_id = @cliente_id;

-- name: ObtenerPedidoCliente :one
SELECT id, creado_en, direccion_entrega, notas FROM pedidos WHERE id = @id AND cliente_id = @cliente_id;

-- Subpedidos de varios pedidos, con su vendedor (la sucursal) y cuántos productos llevan.
-- name: SubpedidosDePedidos :many
SELECT pp.id, pp.pedido_id, pp.estado, pp.motivo_estado, pp.actualizado_en,
       pp.bono_usado, pp.bono_aplicado, pp.bono_ganado,
       su.slug AS proveedor_slug, su.nombre AS proveedor_nombre, su.ciudad AS proveedor_ciudad,
       su.whatsapp AS proveedor_whatsapp, su.visibilidad_precios,
       (SELECT count(*) FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id) AS productos,
       (SELECT coalesce(sum(d.cantidad), 0) FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id)::bigint AS unidades
FROM pedidos_proveedor pp
JOIN sucursales su ON su.id = pp.sucursal_id
WHERE pp.pedido_id = ANY(@pedido_ids::bigint[])
ORDER BY pp.pedido_id, su.nombre, pp.id;

-- name: DetallesDeSubpedidos :many
SELECT id, pedido_proveedor_id, producto_id, sku, nombre, unidad_venta, cantidad,
       precio_estandar, precio_acordado, iva_pct, bono_bp
FROM detalle_pedido
WHERE pedido_proveedor_id = ANY(@subpedido_ids::bigint[])
ORDER BY pedido_proveedor_id, id;

-- name: EventosDeSubpedidos :many
SELECT e.pedido_proveedor_id, e.estado_anterior, e.estado_nuevo, e.nota, e.creado_en, u.nombre AS usuario_nombre
FROM pedido_eventos e
LEFT JOIN usuarios u ON u.id = e.usuario_id
WHERE e.pedido_proveedor_id = ANY(@subpedido_ids::bigint[])
ORDER BY e.pedido_proveedor_id, e.creado_en, e.id;

-- ---------------------------------------------------------------------------
-- Cambios de estado y precios (bloquean el subpedido)
-- ---------------------------------------------------------------------------

-- name: SubpedidoParaCambio :one
SELECT pp.id, pp.pedido_id, pp.proveedor_id, pp.sucursal_id, pp.estado, p.cliente_id, pp.forma_pago
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
WHERE pp.id = @id
FOR UPDATE OF pp;

-- name: CambiarEstadoSubpedido :exec
UPDATE pedidos_proveedor
SET estado = @estado, motivo_estado = sqlc.narg('motivo'),
    operador_id = coalesce(sqlc.narg('operador_id'), operador_id), actualizado_en = now()
WHERE id = @id;

-- name: AsignarOperadorSubpedido :exec
UPDATE pedidos_proveedor
SET operador_id = coalesce(operador_id, @operador_id), actualizado_en = now()
WHERE id = @id;

-- 0 filas = el detalle no es de ese subpedido.
-- name: ActualizarPrecioAcordado :execrows
UPDATE detalle_pedido SET precio_acordado = sqlc.narg('precio_acordado')
WHERE id = @id AND pedido_proveedor_id = @pedido_proveedor_id;

-- Al confirmar, lo que no se negoció queda al precio estándar: así la
-- ferretería ve el precio final aunque la distribuidora oculte sus precios.
-- name: FijarPreciosAlConfirmar :exec
UPDATE detalle_pedido SET precio_acordado = precio_estandar
WHERE pedido_proveedor_id = @pedido_proveedor_id AND precio_acordado IS NULL;

-- Productos sin ningún precio (ni estándar ni acordado): impiden confirmar.
-- name: ContarDetallesSinPrecio :one
SELECT count(*) FROM detalle_pedido
WHERE pedido_proveedor_id = @pedido_proveedor_id AND precio_acordado IS NULL AND precio_estandar IS NULL;

-- ---------------------------------------------------------------------------
-- Bandeja del dashboard
-- ---------------------------------------------------------------------------

-- name: ListarBandeja :many
SELECT pp.id, pp.pedido_id, pp.estado, pp.creado_en, pp.actualizado_en, pp.forma_pago,
       pr.id AS proveedor_id, pr.nombre AS proveedor_nombre, su.id AS sucursal_id, su.nombre AS sucursal_nombre,
       c.id AS cliente_id, c.razon_social AS cliente_razon_social, c.ciudad AS cliente_ciudad,
       (SELECT count(*) FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id) AS productos,
       (SELECT coalesce(sum(coalesce(d.precio_acordado, d.precio_estandar) * d.cantidad), 0)
          FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id)::bigint AS total_sin_iva,
       (SELECT count(*) FROM detalle_pedido d
          WHERE d.pedido_proveedor_id = pp.id AND d.precio_acordado IS NULL AND d.precio_estandar IS NULL) AS sin_precio
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
JOIN proveedores pr ON pr.id = pp.proveedor_id
JOIN sucursales su ON su.id = pp.sucursal_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('estado')::estado_pedido IS NULL OR pp.estado = sqlc.narg('estado'))
  AND (sqlc.narg('busqueda')::text IS NULL OR c.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR pp.pedido_id::text = ltrim(sqlc.narg('busqueda'), '#'))
  AND (sqlc.narg('forma_pago')::text IS NULL OR coalesce(pp.forma_pago, 'sin') = sqlc.narg('forma_pago'))
  AND (sqlc.narg('desde')::date IS NULL OR (pp.creado_en AT TIME ZONE 'America/Bogota')::date >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::date IS NULL OR (pp.creado_en AT TIME ZONE 'America/Bogota')::date <= sqlc.narg('hasta'))
-- orden: recientes (por defecto), antiguos, cliente, mayor_valor, menor_valor.
ORDER BY
  CASE WHEN sqlc.arg('orden')::text = 'cliente' THEN c.razon_social END ASC,
  CASE WHEN sqlc.arg('orden')::text = 'mayor_valor' THEN (SELECT coalesce(sum(coalesce(d.precio_acordado, d.precio_estandar) * d.cantidad), 0)
          FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id) END DESC,
  CASE WHEN sqlc.arg('orden')::text = 'menor_valor' THEN (SELECT coalesce(sum(coalesce(d.precio_acordado, d.precio_estandar) * d.cantidad), 0)
          FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id) END ASC,
  CASE WHEN sqlc.arg('orden')::text = 'antiguos' THEN pp.creado_en END ASC,
  pp.creado_en DESC, pp.id DESC
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarBandeja :one
SELECT count(*)
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('estado')::estado_pedido IS NULL OR pp.estado = sqlc.narg('estado'))
  AND (sqlc.narg('busqueda')::text IS NULL OR c.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR pp.pedido_id::text = ltrim(sqlc.narg('busqueda'), '#'))
  AND (sqlc.narg('forma_pago')::text IS NULL OR coalesce(pp.forma_pago, 'sin') = sqlc.narg('forma_pago'))
  AND (sqlc.narg('desde')::date IS NULL OR (pp.creado_en AT TIME ZONE 'America/Bogota')::date >= sqlc.narg('desde'))
  AND (sqlc.narg('hasta')::date IS NULL OR (pp.creado_en AT TIME ZONE 'America/Bogota')::date <= sqlc.narg('hasta'));

-- Para los números de las pestañas.
-- name: ContarBandejaPorEstado :many
SELECT pp.estado, count(*) AS cantidad
FROM pedidos_proveedor pp
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
GROUP BY pp.estado;

-- name: ObtenerSubpedidoPanel :one
SELECT pp.id, pp.pedido_id, pp.estado, pp.motivo_estado, pp.creado_en, pp.actualizado_en,
       pp.bono_usado, pp.bono_aplicado, pp.bono_ganado, pp.forma_pago,
       p.direccion_entrega, p.notas,
       pr.id AS proveedor_id, pr.nombre AS proveedor_nombre, su.id AS sucursal_id, su.nombre AS sucursal_nombre,
       c.id AS cliente_id, c.razon_social AS cliente_razon_social, c.nit AS cliente_nit, c.ciudad AS cliente_ciudad,
       c.telefono AS cliente_telefono, c.email AS cliente_email,
       o.id AS operador_id, o.nombre AS operador_nombre, ve.id AS vendedor_id, ve.nombre AS vendedor_nombre
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
JOIN proveedores pr ON pr.id = pp.proveedor_id
JOIN sucursales su ON su.id = pp.sucursal_id
LEFT JOIN usuarios o ON o.id = pp.operador_id
LEFT JOIN vendedores ve ON ve.id = pp.vendedor_id
WHERE pp.id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'));

-- Con el stock actual: el aviso de stock solo se ve en el dashboard.
-- name: DetallesSubpedidoPanel :many
SELECT d.id, d.producto_id, d.sku, d.nombre, d.unidad_venta, d.cantidad,
       d.precio_estandar, d.precio_acordado, d.iva_pct, d.bono_bp, pr.stock
FROM detalle_pedido d
JOIN productos pr ON pr.id = d.producto_id
WHERE d.pedido_proveedor_id = @pedido_proveedor_id
ORDER BY d.id;

-- Vínculos de la ferretería con las sucursales del pedido, para revisar el
-- bloqueo (docs/plan-fase2-clientes.md, D5). Se bloquean todos (no solo los
-- bloqueados) para que un bloqueo simultáneo espere o se vea.
-- name: VinculosParaPedido :many
SELECT pc.sucursal_id, su.slug, su.nombre, su.whatsapp, pc.bloqueado_en, pc.motivo_bloqueo
FROM proveedor_clientes pc
JOIN sucursales su ON su.id = pc.sucursal_id
WHERE pc.cliente_id = @cliente_id AND pc.sucursal_id = ANY(@sucursal_ids::bigint[])
ORDER BY su.nombre, su.id
FOR SHARE OF pc;
