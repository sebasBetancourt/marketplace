-- Compras, documento soporte, vendedores e informes (docs/plan-fase8-9-compras-informes.md).
--
-- Una compra registra lo que la distribuidora le compra a un tercero: mercancía
-- (entra al inventario con su costo) o gastos (con categoría y deducible). Su
-- soporte es la factura del proveedor (número y archivo) o un documento soporte
-- que se emite en Factus. De contado, el pago sale como egreso (D4). El stock y
-- el dinero se mueven al registrarla (D3); un documento soporte descartado
-- revierte todo.
--
-- El documento soporte y su nota de ajuste viven en documentos_electronicos
-- (D1): allí la contraparte es un tercero en lugar de un cliente, y su copia
-- fija va en la misma columna "cliente".

-- +goose Up

-- ---------------------------------------------------------------------------
-- Terceros: a quién se le compra (D6)
-- ---------------------------------------------------------------------------

CREATE TABLE terceros (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id    bigint NOT NULL REFERENCES proveedores (id),
    tipo_persona    text NOT NULL CHECK (tipo_persona IN ('juridica', 'natural')),
    tipo_documento  text NOT NULL CHECK (tipo_documento IN ('13', '22', '31', '41', '42', '47', '48')),
    numero          text NOT NULL,
    dv              smallint CHECK (dv BETWEEN 0 AND 9),
    razon_social    text NOT NULL,
    nombre_comercial text,
    direccion       text NOT NULL,
    municipio_codigo char(5) REFERENCES municipios (codigo),
    email           text,
    telefono        text CHECK (telefono IS NULL OR telefono ~ '^\+[1-9][0-9]{7,14}$'),
    responsable_iva boolean NOT NULL DEFAULT false,
    activo          boolean NOT NULL DEFAULT true,
    creado_por      bigint NOT NULL REFERENCES usuarios (id),
    creado_en       timestamptz NOT NULL DEFAULT now(),
    actualizado_en  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, proveedor_id),
    UNIQUE (proveedor_id, tipo_documento, numero),
    CONSTRAINT terceros_dv_solo_nit CHECK (dv IS NULL OR tipo_documento = '31')
);

-- Al registrar una compra se busca por nombre o documento.
CREATE INDEX terceros_nombre_idx ON terceros USING gin (razon_social gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Vendedores: a quién se le atribuye una venta (pregunta 6)
-- ---------------------------------------------------------------------------

CREATE TABLE vendedores (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    nombre       text NOT NULL,
    telefono     text CHECK (telefono IS NULL OR telefono ~ '^\+[1-9][0-9]{7,14}$'),
    -- Si también usa el panel: sus ventas de mostrador y los pedidos que confirma se le atribuyen.
    usuario_id   bigint REFERENCES usuarios (id),
    activo       boolean NOT NULL DEFAULT true,
    creado_en    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, proveedor_id)
);

CREATE UNIQUE INDEX vendedores_nombre_idx ON vendedores (proveedor_id, lower(nombre));
CREATE UNIQUE INDEX vendedores_usuario_idx ON vendedores (usuario_id) WHERE usuario_id IS NOT NULL;

-- El vendedor asignado al cliente en cada sucursal.
ALTER TABLE proveedor_clientes ADD COLUMN vendedor_id bigint,
    ADD CONSTRAINT proveedor_clientes_vendedor_fk FOREIGN KEY (vendedor_id, proveedor_id) REFERENCES vendedores (id, proveedor_id);

-- La venta queda con su vendedor (copia al confirmar o al vender): reasignar el
-- cliente después no cambia las ventas pasadas.
ALTER TABLE pedidos_proveedor ADD COLUMN vendedor_id bigint,
    ADD CONSTRAINT pedidos_proveedor_vendedor_fk FOREIGN KEY (vendedor_id, proveedor_id) REFERENCES vendedores (id, proveedor_id);
ALTER TABLE ventas_mostrador ADD COLUMN vendedor_id bigint,
    ADD CONSTRAINT ventas_mostrador_vendedor_fk FOREIGN KEY (vendedor_id, proveedor_id) REFERENCES vendedores (id, proveedor_id);

-- ---------------------------------------------------------------------------
-- Documentos electrónicos: documento soporte y nota de ajuste (D1)
-- ---------------------------------------------------------------------------

ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_tipo_check;
ALTER TABLE documentos_electronicos ADD CONSTRAINT documentos_electronicos_tipo_check
    CHECK (tipo IN ('factura', 'nota_credito', 'nota_debito', 'documento_soporte', 'nota_ajuste'));
ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_origen_check;
ALTER TABLE documentos_electronicos ADD CONSTRAINT documentos_electronicos_origen_check
    CHECK (origen IN ('pedido', 'mostrador', 'directa', 'compra'));
ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_forma;
ALTER TABLE documentos_electronicos ADD CONSTRAINT documentos_electronicos_forma CHECK (
    (tipo IN ('factura', 'documento_soporte') AND origen IS NOT NULL AND factura_id IS NULL AND concepto IS NULL)
    OR (tipo IN ('nota_credito', 'nota_debito', 'nota_ajuste') AND origen IS NULL AND factura_id IS NOT NULL AND concepto IS NOT NULL)
);

-- La contraparte: un cliente (ventas) o un tercero (compras). "cliente" guarda la copia fija de cualquiera de los dos.
ALTER TABLE documentos_electronicos ALTER COLUMN cliente_id DROP NOT NULL;
ALTER TABLE documentos_electronicos ADD COLUMN tercero_id bigint REFERENCES terceros (id),
    -- Retenciones que se practican (documento soporte y su nota): [{codigo, tarifa}], tarifa en centésimas de punto.
    ADD COLUMN retenciones jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN total_retenciones bigint NOT NULL DEFAULT 0 CHECK (total_retenciones >= 0),
    ADD CONSTRAINT documentos_electronicos_contraparte CHECK (
        (tipo IN ('documento_soporte', 'nota_ajuste') AND tercero_id IS NOT NULL AND cliente_id IS NULL)
        OR (tipo NOT IN ('documento_soporte', 'nota_ajuste') AND cliente_id IS NOT NULL AND tercero_id IS NULL)
    );

CREATE INDEX documentos_electronicos_tercero_idx ON documentos_electronicos (tercero_id) WHERE tercero_id IS NOT NULL;
-- Los informes buscan por fecha de validación.
CREATE INDEX documentos_electronicos_validado_idx ON documentos_electronicos (proveedor_id, validado_en) WHERE estado = 'validada';

ALTER TABLE sucursales
    ADD COLUMN rango_documento_soporte_id integer,
    ADD COLUMN rango_documento_soporte_prefijo text,
    ADD COLUMN rango_nota_ajuste_id integer,
    ADD COLUMN rango_nota_ajuste_prefijo text;

-- ---------------------------------------------------------------------------
-- Compras (D2)
-- ---------------------------------------------------------------------------

CREATE TABLE compras (
    id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id             bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id              bigint NOT NULL,
    tercero_id               bigint NOT NULL,
    fecha                    date NOT NULL,  -- día en Colombia
    soporte                  text NOT NULL CHECK (soporte IN ('factura_proveedor', 'documento_soporte')),
    numero_factura_proveedor text,
    adjunto                  text,  -- archivo de la factura del proveedor (almacenamiento privado)
    documento_id             bigint REFERENCES documentos_electronicos (id),
    -- Solo de contado por ahora (pregunta 3): las cuentas por pagar llegan después.
    forma_pago               text NOT NULL DEFAULT 'contado' CHECK (forma_pago IN ('contado')),
    medio                    text NOT NULL CHECK (medio IN ('efectivo', 'transferencia')),
    cuenta_bancaria_id       bigint,
    egreso_id                bigint REFERENCES egresos (id),
    retenciones              jsonb NOT NULL DEFAULT '[]',
    subtotal                 bigint NOT NULL CHECK (subtotal >= 0),
    descuento                bigint NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    iva                      bigint NOT NULL CHECK (iva >= 0),
    total_retenciones        bigint NOT NULL DEFAULT 0 CHECK (total_retenciones >= 0),
    total                    bigint NOT NULL CHECK (total > 0),  -- con IVA, antes de retenciones
    observacion              text,
    anulada_en               timestamptz,
    anulada_por              bigint REFERENCES usuarios (id),
    motivo_anulacion         text,
    creado_por               bigint NOT NULL REFERENCES usuarios (id),
    creado_en                timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, proveedor_id),
    CONSTRAINT compras_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT compras_tercero_fk FOREIGN KEY (tercero_id, proveedor_id) REFERENCES terceros (id, proveedor_id),
    CONSTRAINT compras_cuenta_fk FOREIGN KEY (cuenta_bancaria_id, proveedor_id) REFERENCES cuentas_bancarias (id, proveedor_id),
    CONSTRAINT compras_medio CHECK ((medio = 'transferencia') = (cuenta_bancaria_id IS NOT NULL)),
    CONSTRAINT compras_soporte CHECK (
        (soporte = 'factura_proveedor' AND numero_factura_proveedor IS NOT NULL AND documento_id IS NULL)
        OR (soporte = 'documento_soporte' AND numero_factura_proveedor IS NULL AND adjunto IS NULL)
    ),
    CONSTRAINT compras_retenciones CHECK (total_retenciones < total),
    CONSTRAINT compras_anulacion CHECK (
        (anulada_en IS NULL) = (motivo_anulacion IS NULL) AND (anulada_en IS NULL) = (anulada_por IS NULL)
    )
);

CREATE INDEX compras_sucursal_idx ON compras (sucursal_id, fecha DESC);
CREATE INDEX compras_tercero_idx ON compras (tercero_id);
CREATE UNIQUE INDEX compras_documento_idx ON compras (documento_id) WHERE documento_id IS NOT NULL;

CREATE TABLE detalle_compra (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    compra_id    bigint NOT NULL REFERENCES compras (id),
    -- Mercancía: un producto de la sucursal; gasto: un concepto con su categoría.
    producto_id  bigint REFERENCES productos (id),
    categoria_id bigint REFERENCES categorias_egreso (id),
    deducible    boolean NOT NULL DEFAULT true,
    codigo       text NOT NULL,
    nombre       text NOT NULL,
    unidad_dian  text NOT NULL REFERENCES unidades_dian (codigo),
    cantidad     integer NOT NULL CHECK (cantidad > 0),
    precio       bigint NOT NULL CHECK (precio >= 0),  -- unitario, sin IVA (el costo de la mercancía)
    iva_pct      smallint NOT NULL CHECK (iva_pct IN (0, 5, 19)),
    base         bigint NOT NULL CHECK (base >= 0),
    iva          bigint NOT NULL CHECK (iva >= 0),
    retenciones  bigint NOT NULL DEFAULT 0 CHECK (retenciones >= 0),
    total        bigint NOT NULL CHECK (total >= 0),
    CONSTRAINT detalle_compra_tipo CHECK ((producto_id IS NULL) <> (categoria_id IS NULL))
);

CREATE INDEX detalle_compra_compra_idx ON detalle_compra (compra_id);

ALTER TABLE documentos_electronicos ADD COLUMN compra_id bigint REFERENCES compras (id);

-- El egreso de una compra se anula con la compra (D4).
ALTER TABLE egresos ADD COLUMN compra_id bigint REFERENCES compras (id);

-- Inventario: la entrada por compra (motivo "ingreso" con su costo), la mercancía
-- devuelta al vendedor (nota de ajuste) y la reversión de una compra anulada o descartada.
ALTER TYPE motivo_movimiento_stock ADD VALUE IF NOT EXISTS 'devolucion_proveedor';
ALTER TYPE motivo_movimiento_stock ADD VALUE IF NOT EXISTS 'reversion_compra';
ALTER TABLE movimientos_stock ADD COLUMN compra_id bigint REFERENCES compras (id);

-- Caja: lo que devuelve el vendedor por una nota de ajuste, y su reversión.
ALTER TABLE movimientos_caja ADD COLUMN compra_id bigint REFERENCES compras (id);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_origen_check;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_origen_check CHECK (origen IN (
    'venta', 'anulacion_venta', 'devolucion', 'recibo', 'anulacion_recibo', 'cobro_pedido',
    'ingreso', 'anulacion_ingreso', 'egreso', 'anulacion_egreso', 'traslado', 'saldo_inicial',
    'cobro_factura', 'anulacion_cobro_factura', 'devolucion_saldo_favor',
    'reintegro_compra', 'anulacion_reintegro_compra'
));
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_documento;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_documento CHECK (
    (origen NOT IN ('venta', 'anulacion_venta') OR venta_id IS NOT NULL)
    AND (origen <> 'devolucion' OR devolucion_id IS NOT NULL)
    AND (origen NOT IN ('recibo', 'anulacion_recibo') OR recibo_id IS NOT NULL)
    AND (origen <> 'cobro_pedido' OR subpedido_id IS NOT NULL)
    AND (origen NOT IN ('ingreso', 'anulacion_ingreso') OR ingreso_id IS NOT NULL)
    AND (origen NOT IN ('egreso', 'anulacion_egreso') OR egreso_id IS NOT NULL)
    AND (origen <> 'traslado' OR traslado_id IS NOT NULL)
    AND (origen <> 'saldo_inicial' OR medio = 'transferencia')
    AND (origen NOT IN ('cobro_factura', 'anulacion_cobro_factura') OR documento_id IS NOT NULL)
    AND (origen <> 'devolucion_saldo_favor' OR saldo_favor_id IS NOT NULL)
    AND (origen NOT IN ('reintegro_compra', 'anulacion_reintegro_compra') OR (documento_id IS NOT NULL AND compra_id IS NOT NULL))
);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_signo;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_signo CHECK (
    (origen IN ('venta', 'recibo', 'cobro_pedido', 'ingreso', 'anulacion_egreso', 'cobro_factura', 'reintegro_compra') AND valor > 0)
    OR (origen IN ('anulacion_venta', 'devolucion', 'anulacion_recibo', 'anulacion_ingreso', 'egreso',
                   'anulacion_cobro_factura', 'devolucion_saldo_favor', 'anulacion_reintegro_compra') AND valor < 0)
    OR origen IN ('traslado', 'saldo_inicial')
);

-- Los informes de caja y recaudo buscan por fecha.
CREATE INDEX IF NOT EXISTS movimientos_caja_fecha_idx ON movimientos_caja (sucursal_id, fecha);
CREATE INDEX IF NOT EXISTS ventas_mostrador_fecha_idx ON ventas_mostrador (sucursal_id, creado_en);

-- ---------------------------------------------------------------------------
-- Permisos: módulos Compras e Informes (D9)
-- ---------------------------------------------------------------------------

ALTER TABLE perfiles_permiso DROP CONSTRAINT perfiles_permiso_asignables;
ALTER TABLE perfiles_permiso ADD CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
    'pedidos:ver', 'pedidos:gestionar',
    'productos:ver', 'productos:editar',
    'stock:ver', 'stock:ajustar',
    'clientes:ver', 'clientes:administrar',
    'bonos:ver', 'bonos:administrar',
    'cartera:ver', 'cartera:gestionar',
    'despachos:ver', 'despachos:gestionar',
    'mostrador:ver', 'mostrador:vender',
    'caja:ver', 'caja:gestionar',
    'facturacion:ver', 'facturacion:gestionar',
    'compras:ver', 'compras:gestionar',
    'informes:ver', 'informes:exportar'
]::text[]);

-- El Contador y el Cajero compran y ven informes (respuestas 5 y 8), si nadie editó su perfil de partida.
UPDATE perfiles_permiso SET permisos = permisos || ARRAY['compras:ver', 'compras:gestionar', 'informes:ver', 'informes:exportar'], actualizado_en = now()
WHERE (nombre = 'Cajero' AND permisos = ARRAY['productos:ver', 'stock:ver', 'cartera:ver', 'cartera:gestionar', 'mostrador:ver',
                                               'mostrador:vender', 'caja:ver', 'facturacion:ver', 'facturacion:gestionar'])
   OR (nombre = 'Contador' AND permisos = ARRAY['pedidos:ver', 'clientes:ver', 'stock:ver', 'bonos:ver', 'mostrador:ver',
                                                 'caja:ver', 'facturacion:ver', 'facturacion:gestionar']);

-- +goose Down

UPDATE perfiles_permiso SET permisos = array_remove(array_remove(array_remove(array_remove(permisos, 'compras:ver'), 'compras:gestionar'), 'informes:ver'), 'informes:exportar');
ALTER TABLE perfiles_permiso DROP CONSTRAINT perfiles_permiso_asignables;
ALTER TABLE perfiles_permiso ADD CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
    'pedidos:ver', 'pedidos:gestionar',
    'productos:ver', 'productos:editar',
    'stock:ver', 'stock:ajustar',
    'clientes:ver', 'clientes:administrar',
    'bonos:ver', 'bonos:administrar',
    'cartera:ver', 'cartera:gestionar',
    'despachos:ver', 'despachos:gestionar',
    'mostrador:ver', 'mostrador:vender',
    'caja:ver', 'caja:gestionar',
    'facturacion:ver', 'facturacion:gestionar'
]::text[]);

DROP INDEX IF EXISTS ventas_mostrador_fecha_idx;
DROP INDEX IF EXISTS movimientos_caja_fecha_idx;

-- Las filas que usen los orígenes nuevos impiden volver atrás (los movimientos son de solo inserción).
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_signo;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_signo CHECK (
    (origen IN ('venta', 'recibo', 'cobro_pedido', 'ingreso', 'anulacion_egreso', 'cobro_factura') AND valor > 0)
    OR (origen IN ('anulacion_venta', 'devolucion', 'anulacion_recibo', 'anulacion_ingreso', 'egreso',
                   'anulacion_cobro_factura', 'devolucion_saldo_favor') AND valor < 0)
    OR origen IN ('traslado', 'saldo_inicial')
);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_documento;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_documento CHECK (
    (origen NOT IN ('venta', 'anulacion_venta') OR venta_id IS NOT NULL)
    AND (origen <> 'devolucion' OR devolucion_id IS NOT NULL)
    AND (origen NOT IN ('recibo', 'anulacion_recibo') OR recibo_id IS NOT NULL)
    AND (origen <> 'cobro_pedido' OR subpedido_id IS NOT NULL)
    AND (origen NOT IN ('ingreso', 'anulacion_ingreso') OR ingreso_id IS NOT NULL)
    AND (origen NOT IN ('egreso', 'anulacion_egreso') OR egreso_id IS NOT NULL)
    AND (origen <> 'traslado' OR traslado_id IS NOT NULL)
    AND (origen <> 'saldo_inicial' OR medio = 'transferencia')
    AND (origen NOT IN ('cobro_factura', 'anulacion_cobro_factura') OR documento_id IS NOT NULL)
    AND (origen <> 'devolucion_saldo_favor' OR saldo_favor_id IS NOT NULL)
);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_origen_check;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_origen_check CHECK (origen IN (
    'venta', 'anulacion_venta', 'devolucion', 'recibo', 'anulacion_recibo', 'cobro_pedido',
    'ingreso', 'anulacion_ingreso', 'egreso', 'anulacion_egreso', 'traslado', 'saldo_inicial',
    'cobro_factura', 'anulacion_cobro_factura', 'devolucion_saldo_favor'
));
ALTER TABLE movimientos_caja DROP COLUMN compra_id;
-- Los valores del enum motivo_movimiento_stock no se quitan (Postgres no lo permite).
ALTER TABLE movimientos_stock DROP COLUMN compra_id;
ALTER TABLE egresos DROP COLUMN compra_id;
ALTER TABLE documentos_electronicos DROP COLUMN compra_id;

DROP TABLE detalle_compra;
DROP TABLE compras;

ALTER TABLE sucursales
    DROP COLUMN rango_documento_soporte_id, DROP COLUMN rango_documento_soporte_prefijo,
    DROP COLUMN rango_nota_ajuste_id, DROP COLUMN rango_nota_ajuste_prefijo;

DROP INDEX documentos_electronicos_validado_idx;
DROP INDEX documentos_electronicos_tercero_idx;
ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_contraparte,
    DROP COLUMN total_retenciones, DROP COLUMN retenciones, DROP COLUMN tercero_id;
ALTER TABLE documentos_electronicos ALTER COLUMN cliente_id SET NOT NULL;
ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_forma;
ALTER TABLE documentos_electronicos ADD CONSTRAINT documentos_electronicos_forma CHECK (
    (tipo = 'factura' AND origen IS NOT NULL AND factura_id IS NULL AND concepto IS NULL)
    OR (tipo <> 'factura' AND origen IS NULL AND factura_id IS NOT NULL AND concepto IS NOT NULL)
);
ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_origen_check;
ALTER TABLE documentos_electronicos ADD CONSTRAINT documentos_electronicos_origen_check
    CHECK (origen IN ('pedido', 'mostrador', 'directa'));
ALTER TABLE documentos_electronicos DROP CONSTRAINT documentos_electronicos_tipo_check;
ALTER TABLE documentos_electronicos ADD CONSTRAINT documentos_electronicos_tipo_check
    CHECK (tipo IN ('factura', 'nota_credito', 'nota_debito'));

ALTER TABLE ventas_mostrador DROP CONSTRAINT ventas_mostrador_vendedor_fk, DROP COLUMN vendedor_id;
ALTER TABLE pedidos_proveedor DROP CONSTRAINT pedidos_proveedor_vendedor_fk, DROP COLUMN vendedor_id;
ALTER TABLE proveedor_clientes DROP CONSTRAINT proveedor_clientes_vendedor_fk, DROP COLUMN vendedor_id;
DROP TABLE vendedores;
DROP TABLE terceros;
