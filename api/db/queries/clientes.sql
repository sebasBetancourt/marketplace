-- name: CrearCliente :one
INSERT INTO clientes (razon_social, nit, ciudad, direccion, telefono, email, acepta_datos_en)
VALUES (@razon_social, @nit, @ciudad, @direccion, @telefono, @email, @acepta_datos_en)
RETURNING id;

-- ---------------------------------------------------------------------------
-- "Mis clientes" (dashboard)
-- Con proveedor_id: solo las ferreterías vinculadas a sus sucursales visibles
-- (les pidieron o las registraron) y solo sus pedidos con ellas.
-- Sin proveedor_id (superadmin): todas, con todos sus pedidos.
-- ---------------------------------------------------------------------------

-- name: ListarClientes :many
SELECT c.id, c.razon_social, c.nit, c.ciudad, c.telefono, c.email, c.estado, c.creado_en,
       coalesce(pc.origen::text, '')::text AS origen, pc.creado_en AS vinculado_en,
       (SELECT count(*) FROM pedidos_proveedor pp JOIN pedidos p ON p.id = pp.pedido_id
         WHERE p.cliente_id = c.id
           AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
           AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))) AS pedidos,
       (SELECT max(pp.creado_en) FROM pedidos_proveedor pp JOIN pedidos p ON p.id = pp.pedido_id
         WHERE p.cliente_id = c.id
           AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
           AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])))::timestamptz AS ultimo_pedido_en,
       EXISTS (SELECT 1 FROM usuarios u WHERE u.cliente_id = c.id) AS tiene_cuenta,
       c.tipo_persona, c.tipo_documento, c.municipio_codigo, c.email_facturacion,
       -- 0 = sin plazo (a contado): el plazo es siempre de 1 a 365.
       coalesce(cond.credito, false)::boolean AS credito, coalesce(cond.plazo_dias, 0)::integer AS plazo_dias,
       coalesce(cond.bloqueado, false)::boolean AS bloqueado,
       -- Sucursales (visibles) donde es cliente.
       (SELECT coalesce(array_agg(su.nombre ORDER BY su.nombre), '{}') FROM proveedor_clientes pc2
        JOIN sucursales su ON su.id = pc2.sucursal_id
        WHERE pc2.cliente_id = c.id AND pc2.proveedor_id = sqlc.narg('proveedor_id')
          AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc2.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])))::text[] AS sucursales
FROM clientes c
LEFT JOIN LATERAL (
    -- El primer vínculo con las sucursales visibles (con el origen pedido, si se filtra).
    SELECT pc.origen, pc.creado_en FROM proveedor_clientes pc
    WHERE pc.cliente_id = c.id AND pc.proveedor_id = sqlc.narg('proveedor_id')
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen = sqlc.narg('origen'))
    ORDER BY pc.creado_en LIMIT 1
) pc ON true
LEFT JOIN LATERAL (
    -- Condiciones en las sucursales visibles (con una sola elegida, las de esa):
    -- a crédito si lo está en alguna, el plazo más corto y bloqueado si lo está en alguna.
    SELECT bool_or(pc3.forma_pago = 'credito') AS credito,
           min(pc3.plazo_dias) FILTER (WHERE pc3.forma_pago = 'credito') AS plazo_dias,
           bool_or(pc3.bloqueado_en IS NOT NULL) AS bloqueado
    FROM proveedor_clientes pc3
    WHERE pc3.cliente_id = c.id
      AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pc3.proveedor_id = sqlc.narg('proveedor_id'))
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc3.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
) cond ON true
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.creado_en IS NOT NULL)
  AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen IS NOT NULL)
  AND (sqlc.narg('busqueda')::text IS NULL
       OR c.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.nit ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.ciudad ILIKE '%' || sqlc.narg('busqueda') || '%')
  AND (NOT @solo_credito::boolean OR coalesce(cond.credito, false))
  AND (NOT @solo_bloqueados::boolean OR coalesce(cond.bloqueado, false))
  -- Mismo criterio que clientes.faltantesFiscales (Go): si cambia uno, cambia el otro.
  AND (NOT @fiscal_incompleto::boolean OR c.tipo_persona IS NULL OR c.tipo_documento IS NULL OR c.nit IS NULL
       OR c.municipio_codigo IS NULL OR coalesce(c.email_facturacion, c.email) IS NULL)
ORDER BY ultimo_pedido_en DESC NULLS LAST, c.razon_social, c.id
LIMIT @limite OFFSET @desplazamiento;

-- name: ContarClientes :one
SELECT count(*)
FROM clientes c
LEFT JOIN LATERAL (
    -- El primer vínculo con las sucursales visibles (con el origen pedido, si se filtra).
    SELECT pc.origen, pc.creado_en FROM proveedor_clientes pc
    WHERE pc.cliente_id = c.id AND pc.proveedor_id = sqlc.narg('proveedor_id')
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
      AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen = sqlc.narg('origen'))
    ORDER BY pc.creado_en LIMIT 1
) pc ON true
LEFT JOIN LATERAL (
    -- Condiciones en las sucursales visibles (con una sola elegida, las de esa):
    -- a crédito si lo está en alguna, el plazo más corto y bloqueado si lo está en alguna.
    SELECT bool_or(pc3.forma_pago = 'credito') AS credito,
           min(pc3.plazo_dias) FILTER (WHERE pc3.forma_pago = 'credito') AS plazo_dias,
           bool_or(pc3.bloqueado_en IS NOT NULL) AS bloqueado
    FROM proveedor_clientes pc3
    WHERE pc3.cliente_id = c.id
      AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pc3.proveedor_id = sqlc.narg('proveedor_id'))
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc3.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
) cond ON true
WHERE (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.creado_en IS NOT NULL)
  AND (sqlc.narg('origen')::origen_cliente IS NULL OR pc.origen IS NOT NULL)
  AND (sqlc.narg('busqueda')::text IS NULL
       OR c.razon_social ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.nit ILIKE '%' || sqlc.narg('busqueda') || '%'
       OR c.ciudad ILIKE '%' || sqlc.narg('busqueda') || '%')
  AND (NOT @solo_credito::boolean OR coalesce(cond.credito, false))
  AND (NOT @solo_bloqueados::boolean OR coalesce(cond.bloqueado, false))
  -- Mismo criterio que clientes.faltantesFiscales (Go): si cambia uno, cambia el otro.
  AND (NOT @fiscal_incompleto::boolean OR c.tipo_persona IS NULL OR c.tipo_documento IS NULL OR c.nit IS NULL
       OR c.municipio_codigo IS NULL OR coalesce(c.email_facturacion, c.email) IS NULL);

-- name: ObtenerClientePanel :one
SELECT c.id, c.razon_social, c.nit, c.ciudad, c.direccion, c.telefono, c.email, c.estado, c.creado_en,
       c.acepta_datos_en, coalesce(pc.origen::text, '')::text AS origen, pc.creado_en AS vinculado_en,
       EXISTS (SELECT 1 FROM usuarios u WHERE u.cliente_id = c.id) AS tiene_cuenta,
       (SELECT coalesce(array_agg(su.nombre ORDER BY su.nombre), '{}') FROM proveedor_clientes pc2
        JOIN sucursales su ON su.id = pc2.sucursal_id
        WHERE pc2.cliente_id = c.id AND pc2.proveedor_id = sqlc.narg('proveedor_id')
          AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc2.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[])))::text[] AS sucursales
FROM clientes c
LEFT JOIN LATERAL (
    SELECT pc.origen, pc.creado_en FROM proveedor_clientes pc
    WHERE pc.cliente_id = c.id AND pc.proveedor_id = sqlc.narg('proveedor_id')
      AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
    ORDER BY pc.creado_en LIMIT 1
) pc ON true
WHERE c.id = @id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.creado_en IS NOT NULL);

-- name: SubpedidosDeCliente :many
SELECT pp.id, pp.pedido_id, pp.estado, pp.creado_en, pr.nombre AS proveedor_nombre, su.nombre AS sucursal_nombre,
       (SELECT count(*) FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id) AS productos,
       (SELECT coalesce(sum(coalesce(d.precio_acordado, d.precio_estandar) * d.cantidad), 0)
          FROM detalle_pedido d WHERE d.pedido_proveedor_id = pp.id)::bigint AS total_sin_iva
FROM pedidos_proveedor pp
JOIN pedidos p ON p.id = pp.pedido_id
JOIN proveedores pr ON pr.id = pp.proveedor_id
JOIN sucursales su ON su.id = pp.sucursal_id
WHERE p.cliente_id = @cliente_id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pp.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pp.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY pp.creado_en DESC, pp.id DESC
LIMIT 50;

-- Una ferretería que ya existe (por NIT o por teléfono del negocio): se vincula
-- en lugar de crear un duplicado.
-- name: BuscarClienteExistente :one
SELECT id FROM clientes
WHERE (sqlc.narg('nit')::text IS NOT NULL AND nit = sqlc.narg('nit')) OR telefono = @telefono
ORDER BY (nit IS NOT DISTINCT FROM sqlc.narg('nit')) DESC, id
LIMIT 1;

-- name: ExigirCambioPassword :exec
UPDATE usuarios SET debe_cambiar_password = true WHERE id = @id;

-- name: ActualizarCliente :exec
UPDATE clientes
SET razon_social = @razon_social, nit = @nit, ciudad = @ciudad, direccion = @direccion,
    telefono = @telefono, email = @email, actualizado_en = now()
WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Municipios (DIVIPOLA). Búsqueda sin tildes: el texto llega ya sin tildes y en
-- minúsculas desde Go (clientes.sinTildes); son unos 1.120, no hace falta índice.
-- ---------------------------------------------------------------------------

-- name: BuscarMunicipios :many
SELECT codigo, nombre, departamento_codigo, departamento
FROM municipios
WHERE codigo LIKE @texto::text || '%'
   OR translate(lower(nombre), 'áéíóúüñ', 'aeiouun') LIKE '%' || @texto || '%'
ORDER BY (translate(lower(nombre), 'áéíóúüñ', 'aeiouun') LIKE @texto || '%') DESC,
         -- Las capitales (código terminado en 001) primero entre los homónimos.
         (right(codigo, 3) = '001') DESC, nombre, codigo
LIMIT 20;

-- name: ObtenerMunicipio :one
SELECT codigo, nombre, departamento_codigo, departamento FROM municipios WHERE codigo = @codigo;

-- ---------------------------------------------------------------------------
-- Datos fiscales (docs/plan-fase2-clientes.md, D1 y D2)
-- ---------------------------------------------------------------------------

-- name: FiscalDeCliente :one
SELECT c.id, c.razon_social, c.tipo_persona, c.tipo_documento, c.nit, c.dv, c.nombre_comercial,
       c.responsabilidades, c.tributo, c.municipio_codigo, c.ciudad, c.direccion, c.telefono, c.email,
       c.email_facturacion, c.latitud, c.longitud,
       c.fiscal_actualizado_en,
       m.nombre AS municipio_nombre, m.departamento AS municipio_departamento,
       -- Quién hizo el último cambio: una cuenta o la propia ferretería.
       pr.nombre AS actualizado_por_cuenta, (u.cliente_id IS NOT NULL)::boolean AS actualizado_por_ferreteria
FROM clientes c
LEFT JOIN municipios m ON m.codigo = c.municipio_codigo
LEFT JOIN usuarios u ON u.id = c.fiscal_actualizado_por
LEFT JOIN proveedores pr ON pr.id = u.proveedor_id
WHERE c.id = @id;

-- name: ActualizarFiscalCliente :exec
UPDATE clientes
SET razon_social = @razon_social, tipo_persona = sqlc.narg('tipo_persona'), tipo_documento = sqlc.narg('tipo_documento'),
    nit = sqlc.narg('nit'), dv = sqlc.narg('dv'), nombre_comercial = sqlc.narg('nombre_comercial'),
    responsabilidades = @responsabilidades, tributo = @tributo, municipio_codigo = sqlc.narg('municipio_codigo'),
    ciudad = @ciudad, direccion = @direccion, telefono = @telefono, email = sqlc.narg('email'),
    email_facturacion = sqlc.narg('email_facturacion'),
    latitud = sqlc.narg('latitud')::float8, longitud = sqlc.narg('longitud')::float8,
    fiscal_actualizado_en = now(), fiscal_actualizado_por = @usuario_id, actualizado_en = now()
WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Condiciones comerciales por sucursal (D3, D4) y bloqueo (D5)
-- ---------------------------------------------------------------------------

-- Sin proveedor_id (superadmin): las de todas las cuentas.
-- name: CondicionesDeCliente :many
SELECT pc.sucursal_id, su.nombre AS sucursal_nombre, pr.nombre AS proveedor_nombre,
       pc.forma_pago, pc.plazo_dias, pc.cupo, su.plazo_credito_defecto,
       pc.bloqueado_en, pc.motivo_bloqueo, u.nombre AS bloqueado_por_nombre, pc.vendedor_id, ve.nombre AS vendedor
FROM proveedor_clientes pc
JOIN sucursales su ON su.id = pc.sucursal_id
JOIN proveedores pr ON pr.id = pc.proveedor_id
LEFT JOIN usuarios u ON u.id = pc.bloqueado_por
LEFT JOIN vendedores ve ON ve.id = pc.vendedor_id
WHERE pc.cliente_id = @cliente_id
  AND (sqlc.narg('proveedor_id')::bigint IS NULL OR pc.proveedor_id = sqlc.narg('proveedor_id'))
  AND (sqlc.narg('sucursal_ids')::bigint[] IS NULL OR pc.sucursal_id = ANY(sqlc.narg('sucursal_ids')::bigint[]))
ORDER BY pr.nombre, su.es_principal DESC, su.nombre, su.id;

-- El vínculo de una sucursal con el cliente, bloqueado para cambiarlo.
-- name: CondicionParaCambio :one
SELECT pc.forma_pago, pc.plazo_dias, pc.cupo, pc.bloqueado_en, pc.motivo_bloqueo, su.plazo_credito_defecto
FROM proveedor_clientes pc
JOIN sucursales su ON su.id = pc.sucursal_id
WHERE pc.cliente_id = @cliente_id AND pc.sucursal_id = @sucursal_id AND pc.proveedor_id = @proveedor_id
FOR UPDATE OF pc;

-- name: ActualizarCondiciones :exec
UPDATE proveedor_clientes
SET forma_pago = @forma_pago, plazo_dias = sqlc.narg('plazo_dias'), cupo = sqlc.narg('cupo')
WHERE cliente_id = @cliente_id AND sucursal_id = @sucursal_id AND proveedor_id = @proveedor_id;

-- motivo NULL = desbloquear.
-- name: CambiarBloqueoCliente :exec
UPDATE proveedor_clientes
SET bloqueado_en = CASE WHEN sqlc.narg('motivo')::text IS NULL THEN NULL ELSE coalesce(bloqueado_en, now()) END,
    bloqueado_por = CASE WHEN sqlc.narg('motivo')::text IS NULL THEN NULL ELSE @usuario_id::bigint END,
    motivo_bloqueo = sqlc.narg('motivo')
WHERE cliente_id = @cliente_id AND sucursal_id = @sucursal_id AND proveedor_id = @proveedor_id;

-- ---------------------------------------------------------------------------
-- Tienda: "Mi ferretería"
-- ---------------------------------------------------------------------------

-- Sucursales que tienen bloqueada a la ferretería (ve el motivo y el WhatsApp, D5).
-- name: BloqueosDeCliente :many
SELECT su.slug, su.nombre, su.whatsapp, pc.motivo_bloqueo
FROM proveedor_clientes pc
JOIN sucursales su ON su.id = pc.sucursal_id
WHERE pc.cliente_id = @cliente_id AND pc.bloqueado_en IS NOT NULL
ORDER BY su.nombre, su.id;

-- name: ActualizarUbicacionCliente :exec
UPDATE clientes
SET latitud = @latitud::float8, longitud = @longitud::float8,
    fiscal_actualizado_en = now(), fiscal_actualizado_por = @usuario_id, actualizado_en = now()
WHERE id = @id;

-- ---------------------------------------------------------------------------
-- Invitaciones a la tienda (D10)
-- ---------------------------------------------------------------------------

-- Generar una nueva anula la anterior (una sola vigente por ferretería).
-- name: AnularInvitacionesCliente :exec
UPDATE invitaciones_cliente SET anulada_en = now()
WHERE cliente_id = @cliente_id AND usada_en IS NULL AND anulada_en IS NULL;

-- name: CrearInvitacion :one
INSERT INTO invitaciones_cliente (cliente_id, proveedor_id, creado_por, token_hash, vence_en)
VALUES (@cliente_id, @proveedor_id, @creado_por, @token_hash, @vence_en)
RETURNING id;

-- La vigente (sin usar, sin anular y sin vencer), para mostrarla en la ficha.
-- name: InvitacionVigente :one
SELECT i.creado_en, i.vence_en, pr.nombre AS proveedor_nombre
FROM invitaciones_cliente i
JOIN proveedores pr ON pr.id = i.proveedor_id
WHERE i.cliente_id = @cliente_id AND i.usada_en IS NULL AND i.anulada_en IS NULL AND i.vence_en > now();

-- ---------------------------------------------------------------------------
-- Importación de clientes (docs/plan-fase2-clientes.md, sección 5)
-- ---------------------------------------------------------------------------

-- Un número sin tipo cuenta como NIT (igual que el índice único).
-- name: ClientePorDocumento :one
SELECT id FROM clientes WHERE coalesce(tipo_documento, '31') = @tipo_documento AND nit = @nit;

-- name: ClientePorTelefono :one
SELECT id FROM clientes WHERE telefono = @telefono ORDER BY id LIMIT 1;

-- Municipios con ese nombre exacto (sin tildes ni mayúsculas), y opcionalmente
-- ese departamento. Más de uno = hay que usar el código DANE.
-- name: MunicipiosPorNombre :many
SELECT codigo, nombre, departamento_codigo, departamento FROM municipios
WHERE translate(lower(nombre), 'áéíóúüñ', 'aeiouun') = @nombre::text
  AND (@departamento::text = '' OR translate(lower(departamento), 'áéíóúüñ', 'aeiouun') = @departamento::text)
ORDER BY codigo
LIMIT 5;

-- Completa solo lo vacío: nunca pisa lo que ya tiene la ferretería. El
-- documento va completo (tipo, número y DV) o no va. Las responsabilidades
-- se completan si están en "no aplica".
-- name: CompletarFiscalCliente :exec
UPDATE clientes
SET tipo_persona = coalesce(tipo_persona, sqlc.narg('tipo_persona')),
    tipo_documento = CASE WHEN nit IS NULL AND sqlc.narg('nit')::text IS NOT NULL THEN sqlc.narg('tipo_documento') ELSE tipo_documento END,
    dv = CASE WHEN nit IS NULL AND sqlc.narg('nit')::text IS NOT NULL THEN sqlc.narg('dv') ELSE dv END,
    nit = coalesce(nit, sqlc.narg('nit')),
    nombre_comercial = coalesce(nombre_comercial, sqlc.narg('nombre_comercial')),
    responsabilidades = CASE WHEN responsabilidades = '{R-99-PN}' AND sqlc.narg('responsabilidades')::text[] IS NOT NULL
                             THEN sqlc.narg('responsabilidades')::text[] ELSE responsabilidades END,
    ciudad = CASE WHEN municipio_codigo IS NULL AND sqlc.narg('ciudad')::text IS NOT NULL THEN sqlc.narg('ciudad') ELSE ciudad END,
    municipio_codigo = coalesce(municipio_codigo, sqlc.narg('municipio_codigo')),
    email = coalesce(email, sqlc.narg('email')),
    email_facturacion = coalesce(email_facturacion, sqlc.narg('email_facturacion')),
    fiscal_actualizado_en = now(), fiscal_actualizado_por = @usuario_id, actualizado_en = now()
WHERE id = @id;

-- name: PlazoCreditoDeSucursal :one
SELECT plazo_credito_defecto FROM sucursales WHERE id = @id;
