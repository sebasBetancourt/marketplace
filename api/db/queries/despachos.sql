-- Guías de despacho (docs/plan-fase4-despacho.md).

-- Lo que se congela en la guía, con el subpedido bloqueado.
-- name: SubpedidoParaGuia :one
SELECT pp.id, pp.pedido_id, pp.proveedor_id, pp.sucursal_id, pp.estado, pp.forma_pago, pp.bono_aplicado,
       p.creado_en AS pedido_en, p.direccion_entrega,
       c.id AS cliente_id, c.razon_social, c.nit, c.tipo_documento, c.dv, c.telefono,
       c.latitud, c.longitud, m.nombre AS municipio, m.departamento,
       su.nombre AS sucursal_nombre, su.whatsapp AS sucursal_whatsapp, su.prefijo_guia
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
JOIN sucursales su ON su.id = pp.sucursal_id
LEFT JOIN municipios m ON m.codigo = c.municipio_codigo
WHERE pp.id = @id
FOR UPDATE OF pp;

-- name: LineasParaGuia :many
SELECT d.sku, d.nombre, d.unidad_venta, d.cantidad, coalesce(d.precio_acordado, d.precio_estandar) AS precio, d.iva_pct
FROM detalle_pedido d
WHERE d.pedido_proveedor_id = @pedido_proveedor_id
ORDER BY d.id;

-- name: GuiaVigenteDeSubpedido :one
SELECT g.id, g.prefijo, g.numero, g.despachador_nombre, g.creado_en
FROM guias_despacho g
WHERE g.subpedido_id = @subpedido_id AND g.anulada_en IS NULL;

-- name: CrearGuia :one
INSERT INTO guias_despacho (proveedor_id, sucursal_id, subpedido_id, prefijo, numero, despachador_nombre,
                            despachador_cedula, datos, notas, creado_por)
VALUES (@proveedor_id, @sucursal_id, @subpedido_id, @prefijo, @numero, @despachador_nombre,
        sqlc.narg('despachador_cedula'), @datos, sqlc.narg('notas'), @creado_por)
RETURNING id;

-- name: ObtenerGuia :one
SELECT g.id, g.proveedor_id, g.sucursal_id, g.subpedido_id, g.prefijo, g.numero, g.despachador_nombre,
       g.despachador_cedula, g.datos, g.notas, g.anulada_en, g.motivo_anulacion, g.creado_en,
       u.nombre AS creado_por_nombre, pp.estado, pp.pedido_id, p.cliente_id
FROM guias_despacho g
JOIN usuarios u ON u.id = g.creado_por
JOIN pedidos_proveedor pp ON pp.id = g.subpedido_id
JOIN pedidos p ON p.id = pp.pedido_id
WHERE g.id = @id;

-- name: AnularGuia :execrows
UPDATE guias_despacho SET anulada_en = now(), anulada_por = @usuario_id, motivo_anulacion = @motivo
WHERE id = @id AND anulada_en IS NULL;

-- name: AnularEnlacesGuia :exec
UPDATE enlaces_guia SET anulado_en = now() WHERE guia_id = @guia_id AND anulado_en IS NULL;

-- name: CrearEnlaceGuia :exec
INSERT INTO enlaces_guia (guia_id, token_hash, vence_en, creado_por) VALUES (@guia_id, @token_hash, @vence_en, @creado_por);

-- Un enlace sirve si no venció ni se anuló, la guía sigue vigente y el pedido no se entregó.
-- name: GuiaPorEnlace :one
SELECT g.id
FROM enlaces_guia e
JOIN guias_despacho g ON g.id = e.guia_id
JOIN pedidos_proveedor pp ON pp.id = g.subpedido_id
WHERE e.token_hash = @token_hash AND e.anulado_en IS NULL AND e.vence_en > now()
  AND g.anulada_en IS NULL AND pp.estado = 'confirmado';

-- Lo confirmado sin entregar, para organizar la salida (con o sin guía).
-- name: ListarDespachos :many
SELECT pp.id, pp.pedido_id, pp.sucursal_id, su.nombre AS sucursal_nombre, pp.forma_pago, pp.bono_aplicado,
       p.direccion_entrega, c.id AS cliente_id, c.razon_social, c.telefono, c.latitud, c.longitud,
       m.nombre AS municipio, m.departamento,
       (SELECT max(e.creado_en) FROM pedido_eventos e
         WHERE e.pedido_proveedor_id = pp.id AND e.estado_nuevo = 'confirmado')::timestamptz AS confirmado_en,
       g.id AS guia_id, g.prefijo AS guia_prefijo, g.numero AS guia_numero, g.creado_en AS guia_en,
       er.id AS entrega_id, er.creado_en AS entrega_reportada_en
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN clientes c ON c.id = p.cliente_id
JOIN sucursales su ON su.id = pp.sucursal_id
LEFT JOIN municipios m ON m.codigo = c.municipio_codigo
LEFT JOIN guias_despacho g ON g.subpedido_id = pp.id AND g.anulada_en IS NULL
LEFT JOIN entregas_subpedido er ON er.subpedido_id = pp.id AND er.estado = 'reportada'
WHERE pp.estado = 'confirmado'
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
  AND (sqlc.narg('con_guia')::boolean IS NULL OR (g.id IS NOT NULL) = sqlc.narg('con_guia'))
ORDER BY confirmado_en NULLS FIRST, pp.id
LIMIT 300;

-- Líneas de varios subpedidos (para el total de cada despacho).
-- name: LineasDeSubpedidos :many
SELECT d.pedido_proveedor_id, coalesce(d.precio_acordado, d.precio_estandar) AS precio, d.cantidad, d.iva_pct
FROM detalle_pedido d
WHERE d.pedido_proveedor_id = ANY(@ids::bigint[])
ORDER BY d.pedido_proveedor_id, d.id;

-- Guías vigentes de varios subpedidos (detalle del pedido y "despachado" en la tienda).
-- name: GuiasDeSubpedidos :many
SELECT g.subpedido_id, g.id, g.prefijo, g.numero, g.despachador_nombre, g.creado_en
FROM guias_despacho g
WHERE g.subpedido_id = ANY(@ids::bigint[]) AND g.anulada_en IS NULL;
