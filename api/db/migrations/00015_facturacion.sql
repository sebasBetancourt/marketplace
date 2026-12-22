-- Facturación electrónica con Factus (docs/plan-fase6-7-facturacion.md).
--
-- Integraciones: una cuenta registra conexiones de Factus (un emisor, un NIT
-- cada una) con las credenciales cifradas; cada sucursal elige su conexión y
-- sus rangos. Un documento electrónico (factura, nota crédito o nota débito)
-- copia el cliente, las líneas y los totales al emitirse, y no se edita.
-- Facturar no toca la cartera ni la caja (D6); la factura directa a crédito y la
-- nota débito sí crean su cuenta por cobrar (D8b, D12).

-- +goose Up

-- ---------------------------------------------------------------------------
-- Unidades de medida de la DIAN (la lista de Factus)
-- ---------------------------------------------------------------------------

CREATE TABLE unidades_dian (
    codigo text PRIMARY KEY,
    nombre text NOT NULL
);

INSERT INTO unidades_dian (codigo, nombre) VALUES
    ('94', 'unidad'), ('BX', 'caja'), ('CMT', 'centímetro'), ('HUR', 'hora'), ('KGM', 'kilogramo'),
    ('LBR', 'libra'), ('LTR', 'litro'), ('MLT', 'mililitro'), ('MTK', 'metro cuadrado'), ('MTQ', 'metro cúbico'),
    ('MTR', 'metro'), ('NMP', 'número de paquetes'), ('NPR', 'número de pares'), ('DAY', 'día'), ('DZN', 'docena'),
    ('GLL', 'galón'), ('GRM', 'gramo'), ('WEE', 'semana');

ALTER TABLE productos ADD COLUMN unidad_dian text NOT NULL DEFAULT '94' REFERENCES unidades_dian (codigo);

-- La factura directa descuenta el stock como el mostrador (D8b).
ALTER TYPE motivo_movimiento_stock ADD VALUE IF NOT EXISTS 'factura_directa';

-- ---------------------------------------------------------------------------
-- Integraciones: conexiones de Factus
-- ---------------------------------------------------------------------------

CREATE TABLE conexiones_factus (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id   bigint NOT NULL REFERENCES proveedores (id),
    nombre         text NOT NULL,
    version        text NOT NULL DEFAULT 'v2' CHECK (version IN ('v2')),
    ambiente       text NOT NULL CHECK (ambiente IN ('sandbox', 'produccion')),
    client_id      text NOT NULL,
    client_secret  bytea NOT NULL,  -- cifrado con AUTH_ENCRYPTION_KEY
    usuario        text NOT NULL,   -- el correo de la cuenta en Factus
    password       bytea NOT NULL,  -- cifrada
    activa         boolean NOT NULL DEFAULT true,
    verificada_en  timestamptz,     -- última prueba exitosa
    ultimo_error   text,
    creado_por     bigint NOT NULL REFERENCES usuarios (id),
    creado_en      timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, proveedor_id),
    UNIQUE (proveedor_id, nombre)
);

-- Cada sucursal elige su conexión (propia o compartida) y sus rangos (ids de Factus).
ALTER TABLE sucursales
    ADD COLUMN conexion_factus_id bigint,
    ADD COLUMN rango_factura_id integer,
    ADD COLUMN rango_factura_prefijo text,
    ADD COLUMN rango_nota_credito_id integer,
    ADD COLUMN rango_nota_credito_prefijo text,
    ADD COLUMN rango_nota_debito_id integer,
    ADD COLUMN rango_nota_debito_prefijo text,
    ADD CONSTRAINT sucursales_conexion_factus_fk FOREIGN KEY (conexion_factus_id, proveedor_id)
        REFERENCES conexiones_factus (id, proveedor_id);

-- ---------------------------------------------------------------------------
-- Documentos electrónicos
-- ---------------------------------------------------------------------------

CREATE TABLE documentos_electronicos (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id       bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id        bigint NOT NULL,
    conexion_id        bigint NOT NULL,
    ambiente           text NOT NULL CHECK (ambiente IN ('sandbox', 'produccion')),
    tipo               text NOT NULL CHECK (tipo IN ('factura', 'nota_credito', 'nota_debito')),
    -- El código de referencia que se manda a Factus: el mismo en cada reintento (D5).
    referencia         text NOT NULL UNIQUE,
    -- descartada: rechazada que no se va a corregir (nunca llegó a la DIAN); revierte lo que movió.
    estado             text NOT NULL DEFAULT 'enviando' CHECK (estado IN ('enviando', 'validada', 'rechazada', 'descartada')),
    intentos           integer NOT NULL DEFAULT 0,
    proximo_intento_en timestamptz,
    origen             text CHECK (origen IN ('pedido', 'mostrador', 'directa')),  -- de una factura
    factura_id         bigint REFERENCES documentos_electronicos (id),             -- de una nota
    concepto           smallint,  -- de una nota: el código de corrección de la DIAN
    venta_mostrador_id bigint REFERENCES ventas_mostrador (id),
    cliente_id         bigint NOT NULL REFERENCES clientes (id),
    cliente            jsonb NOT NULL,  -- copia fija de los datos fiscales
    forma_pago         text NOT NULL CHECK (forma_pago IN ('contado', 'credito')),
    vence_en           date,
    pagos              jsonb NOT NULL DEFAULT '[]',  -- medios (contado) para Factus
    observacion        text,
    subtotal           bigint NOT NULL CHECK (subtotal >= 0),
    descuento          bigint NOT NULL CHECK (descuento >= 0),
    iva                bigint NOT NULL CHECK (iva >= 0),
    total              bigint NOT NULL CHECK (total >= 0),
    total_factus       bigint,  -- el que devolvió Factus (hallazgo 1)
    numero             text,
    cufe               text,    -- CUFE de la factura o CUDE de la nota
    qr                 text,
    url_publica        text,
    validado_en        timestamptz,
    errores_dian       jsonb,
    ultimo_error       text,
    pdf                text,    -- claves en el almacenamiento privado
    xml                text,
    creado_por         bigint NOT NULL REFERENCES usuarios (id),
    creado_en          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT documentos_electronicos_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT documentos_electronicos_conexion_fk FOREIGN KEY (conexion_id, proveedor_id) REFERENCES conexiones_factus (id, proveedor_id),
    CONSTRAINT documentos_electronicos_forma CHECK (
        (tipo = 'factura' AND origen IS NOT NULL AND factura_id IS NULL AND concepto IS NULL)
        OR (tipo <> 'factura' AND origen IS NULL AND factura_id IS NOT NULL AND concepto IS NOT NULL)
    ),
    CONSTRAINT documentos_electronicos_validada CHECK (
        estado <> 'validada' OR (numero IS NOT NULL AND cufe IS NOT NULL AND validado_en IS NOT NULL)
    )
);

CREATE INDEX documentos_electronicos_sucursal_idx ON documentos_electronicos (sucursal_id, creado_en DESC);
CREATE INDEX documentos_electronicos_pendientes_idx ON documentos_electronicos (proximo_intento_en) WHERE estado = 'enviando';
CREATE INDEX documentos_electronicos_factura_idx ON documentos_electronicos (factura_id) WHERE factura_id IS NOT NULL;
CREATE INDEX documentos_electronicos_cliente_idx ON documentos_electronicos (cliente_id);

CREATE TABLE detalle_documento_electronico (
    id                         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    documento_id               bigint NOT NULL REFERENCES documentos_electronicos (id),
    detalle_pedido_id          bigint REFERENCES detalle_pedido (id),
    detalle_venta_mostrador_id bigint REFERENCES detalle_venta_mostrador (id),
    detalle_factura_id         bigint REFERENCES detalle_documento_electronico (id),  -- de una nota: la línea que corrige
    producto_id                bigint REFERENCES productos (id),  -- NULL = concepto libre
    codigo                     text NOT NULL,
    nombre                     text NOT NULL,
    unidad_dian                text NOT NULL REFERENCES unidades_dian (codigo),
    cantidad                   integer NOT NULL CHECK (cantidad > 0),
    precio                     bigint NOT NULL CHECK (precio >= 0),  -- sin IVA
    descuento                  bigint NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    iva_pct                    smallint NOT NULL CHECK (iva_pct IN (0, 5, 19)),
    base                       bigint NOT NULL CHECK (base >= 0),
    iva                        bigint NOT NULL CHECK (iva >= 0),
    total                      bigint NOT NULL CHECK (total >= 0)
);

CREATE INDEX detalle_documento_electronico_documento_idx ON detalle_documento_electronico (documento_id);
CREATE INDEX detalle_documento_electronico_pedido_idx ON detalle_documento_electronico (detalle_pedido_id) WHERE detalle_pedido_id IS NOT NULL;

-- Qué subpedidos cubre una factura (varios, del mismo cliente y sucursal).
CREATE TABLE documento_subpedidos (
    documento_id bigint NOT NULL REFERENCES documentos_electronicos (id),
    subpedido_id bigint NOT NULL REFERENCES pedidos_proveedor (id),
    PRIMARY KEY (documento_id, subpedido_id)
);

CREATE INDEX documento_subpedidos_subpedido_idx ON documento_subpedidos (subpedido_id);

-- Venta de mostrador facturada y devoluciones que esperan su nota crédito (D8).
ALTER TABLE ventas_mostrador ADD COLUMN factura_id bigint REFERENCES documentos_electronicos (id);
ALTER TABLE devoluciones_mostrador ADD COLUMN requiere_nota boolean NOT NULL DEFAULT false,
    ADD COLUMN nota_credito_id bigint REFERENCES documentos_electronicos (id);

-- ---------------------------------------------------------------------------
-- Cartera: cuentas de una factura directa o de una nota débito, y las notas
-- ---------------------------------------------------------------------------

-- Sin uso hasta ahora: un pedido puede tener varias facturas (documento_subpedidos).
ALTER TABLE cuentas_por_cobrar DROP COLUMN factura_id;
ALTER TABLE cuentas_por_cobrar ADD COLUMN documento_id bigint REFERENCES documentos_electronicos (id);
ALTER TABLE cuentas_por_cobrar DROP CONSTRAINT cuentas_por_cobrar_origen_check;
ALTER TABLE cuentas_por_cobrar ADD CONSTRAINT cuentas_por_cobrar_origen_check
    CHECK (origen IN ('pedido', 'saldo_inicial', 'factura', 'nota_debito'));
ALTER TABLE cuentas_por_cobrar DROP CONSTRAINT cuentas_por_cobrar_origen;
ALTER TABLE cuentas_por_cobrar ADD CONSTRAINT cuentas_por_cobrar_origen CHECK (
    (origen = 'pedido' AND pedido_proveedor_id IS NOT NULL AND plazo_dias IS NOT NULL AND numero_externo IS NULL
        AND documento_id IS NULL
        AND ((entregado_en IS NULL AND vence_en IS NULL) OR vence_en = entregado_en + plazo_dias))
    OR (origen = 'saldo_inicial' AND pedido_proveedor_id IS NULL AND numero_externo IS NOT NULL AND vence_en IS NOT NULL
        AND documento_id IS NULL)
    -- numero_externo: el número electrónico (nace al validarse el documento).
    OR (origen IN ('factura', 'nota_debito') AND pedido_proveedor_id IS NULL AND numero_externo IS NOT NULL
        AND documento_id IS NOT NULL AND plazo_dias IS NOT NULL AND vence_en IS NOT NULL)
);
CREATE UNIQUE INDEX cuentas_por_cobrar_documento_idx ON cuentas_por_cobrar (documento_id) WHERE documento_id IS NOT NULL;

ALTER TABLE movimientos_cartera ADD COLUMN documento_id bigint REFERENCES documentos_electronicos (id);
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_tipo_check;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_tipo_check CHECK (tipo IN (
    'abono', 'reversion_abono', 'aplicacion_saldo_favor', 'reversion_aplicacion', 'nota_credito', 'nota_debito'
));
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_signo;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_signo CHECK (
    (tipo IN ('abono', 'aplicacion_saldo_favor', 'nota_credito') AND monto < 0)
    OR (tipo IN ('reversion_abono', 'reversion_aplicacion', 'nota_debito') AND monto > 0)
);
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_nota
    CHECK (tipo NOT IN ('nota_credito', 'nota_debito') OR documento_id IS NOT NULL);

ALTER TABLE movimientos_saldo_favor ADD COLUMN documento_id bigint REFERENCES documentos_electronicos (id);
ALTER TABLE movimientos_saldo_favor DROP CONSTRAINT movimientos_saldo_favor_tipo_check;
ALTER TABLE movimientos_saldo_favor ADD CONSTRAINT movimientos_saldo_favor_tipo_check CHECK (tipo IN (
    'excedente', 'anticipo', 'aplicacion', 'devolucion', 'saldo_inicial', 'reversion', 'nota_credito'
));
ALTER TABLE movimientos_saldo_favor DROP CONSTRAINT movimientos_saldo_favor_signo;
ALTER TABLE movimientos_saldo_favor ADD CONSTRAINT movimientos_saldo_favor_signo CHECK (
    (tipo IN ('excedente', 'anticipo', 'saldo_inicial', 'nota_credito') AND monto > 0)
    OR (tipo IN ('aplicacion', 'devolucion') AND monto < 0)
    OR tipo = 'reversion'
);

-- El bono ganado con lo devuelto se descuenta (D11).
ALTER TYPE tipo_movimiento_billetera ADD VALUE IF NOT EXISTS 'reversion_devolucion';

-- ---------------------------------------------------------------------------
-- Caja: cobro de una factura directa y devolución del saldo a favor (hallazgo 4)
-- ---------------------------------------------------------------------------

ALTER TABLE movimientos_caja
    ADD COLUMN documento_id bigint REFERENCES documentos_electronicos (id),
    ADD COLUMN saldo_favor_id bigint REFERENCES movimientos_saldo_favor (id);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_origen_check;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_origen_check CHECK (origen IN (
    'venta', 'anulacion_venta', 'devolucion', 'recibo', 'anulacion_recibo', 'cobro_pedido',
    'ingreso', 'anulacion_ingreso', 'egreso', 'anulacion_egreso', 'traslado', 'saldo_inicial',
    'cobro_factura', 'anulacion_cobro_factura', 'devolucion_saldo_favor'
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
);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_signo;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_signo CHECK (
    (origen IN ('venta', 'recibo', 'cobro_pedido', 'ingreso', 'anulacion_egreso', 'cobro_factura') AND valor > 0)
    OR (origen IN ('anulacion_venta', 'devolucion', 'anulacion_recibo', 'anulacion_ingreso', 'egreso',
                   'anulacion_cobro_factura', 'devolucion_saldo_favor') AND valor < 0)
    OR origen IN ('traslado', 'saldo_inicial')
);

-- ---------------------------------------------------------------------------
-- Permisos: módulo Facturación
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
    'facturacion:ver', 'facturacion:gestionar'
]::text[]);

-- El Contador y el Cajero emiten (respuesta 8), si nadie editó su perfil de partida.
UPDATE perfiles_permiso SET permisos = permisos || ARRAY['facturacion:ver', 'facturacion:gestionar'], actualizado_en = now()
WHERE (nombre = 'Cajero' AND permisos = ARRAY['productos:ver', 'stock:ver', 'cartera:ver', 'cartera:gestionar', 'mostrador:ver', 'mostrador:vender', 'caja:ver'])
   OR (nombre = 'Contador' AND permisos = ARRAY['pedidos:ver', 'clientes:ver', 'stock:ver', 'bonos:ver', 'mostrador:ver', 'caja:ver']);

-- +goose Down

UPDATE perfiles_permiso SET permisos = array_remove(array_remove(permisos, 'facturacion:ver'), 'facturacion:gestionar');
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
    'caja:ver', 'caja:gestionar'
]::text[]);

-- Las filas que usen los valores nuevos impiden volver atrás (los movimientos son de solo inserción).
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_signo;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_signo CHECK (
    (origen IN ('venta', 'recibo', 'cobro_pedido', 'ingreso', 'anulacion_egreso') AND valor > 0)
    OR (origen IN ('anulacion_venta', 'devolucion', 'anulacion_recibo', 'anulacion_ingreso', 'egreso') AND valor < 0)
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
);
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_origen_check;
ALTER TABLE movimientos_caja ADD CONSTRAINT movimientos_caja_origen_check CHECK (origen IN (
    'venta', 'anulacion_venta', 'devolucion', 'recibo', 'anulacion_recibo', 'cobro_pedido',
    'ingreso', 'anulacion_ingreso', 'egreso', 'anulacion_egreso', 'traslado', 'saldo_inicial'
));
ALTER TABLE movimientos_caja DROP COLUMN saldo_favor_id, DROP COLUMN documento_id;

ALTER TABLE movimientos_saldo_favor DROP CONSTRAINT movimientos_saldo_favor_signo;
ALTER TABLE movimientos_saldo_favor ADD CONSTRAINT movimientos_saldo_favor_signo CHECK (
    (tipo IN ('excedente', 'anticipo', 'saldo_inicial') AND monto > 0)
    OR (tipo IN ('aplicacion', 'devolucion') AND monto < 0)
    OR tipo = 'reversion'
);
ALTER TABLE movimientos_saldo_favor DROP CONSTRAINT movimientos_saldo_favor_tipo_check;
ALTER TABLE movimientos_saldo_favor ADD CONSTRAINT movimientos_saldo_favor_tipo_check CHECK (tipo IN (
    'excedente', 'anticipo', 'aplicacion', 'devolucion', 'saldo_inicial', 'reversion'
));
ALTER TABLE movimientos_saldo_favor DROP COLUMN documento_id;

ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_nota;
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_signo;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_signo CHECK (
    (tipo IN ('abono', 'aplicacion_saldo_favor') AND monto < 0)
    OR (tipo IN ('reversion_abono', 'reversion_aplicacion') AND monto > 0)
);
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_tipo_check;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_tipo_check CHECK (tipo IN (
    'abono', 'reversion_abono', 'aplicacion_saldo_favor', 'reversion_aplicacion'
));
ALTER TABLE movimientos_cartera DROP COLUMN documento_id;

DROP INDEX cuentas_por_cobrar_documento_idx;
ALTER TABLE cuentas_por_cobrar DROP CONSTRAINT cuentas_por_cobrar_origen;
ALTER TABLE cuentas_por_cobrar ADD CONSTRAINT cuentas_por_cobrar_origen CHECK (
    (origen = 'pedido' AND pedido_proveedor_id IS NOT NULL AND plazo_dias IS NOT NULL AND numero_externo IS NULL
        AND ((entregado_en IS NULL AND vence_en IS NULL) OR vence_en = entregado_en + plazo_dias))
    OR (origen = 'saldo_inicial' AND pedido_proveedor_id IS NULL AND numero_externo IS NOT NULL AND vence_en IS NOT NULL)
);
ALTER TABLE cuentas_por_cobrar DROP CONSTRAINT cuentas_por_cobrar_origen_check;
ALTER TABLE cuentas_por_cobrar ADD CONSTRAINT cuentas_por_cobrar_origen_check CHECK (origen IN ('pedido', 'saldo_inicial'));
ALTER TABLE cuentas_por_cobrar DROP COLUMN documento_id;
ALTER TABLE cuentas_por_cobrar ADD COLUMN factura_id bigint;

ALTER TABLE devoluciones_mostrador DROP COLUMN nota_credito_id, DROP COLUMN requiere_nota;
ALTER TABLE ventas_mostrador DROP COLUMN factura_id;
DROP TABLE documento_subpedidos;
DROP TABLE detalle_documento_electronico;
DROP TABLE documentos_electronicos;

ALTER TABLE sucursales DROP CONSTRAINT sucursales_conexion_factus_fk,
    DROP COLUMN conexion_factus_id, DROP COLUMN rango_factura_id, DROP COLUMN rango_factura_prefijo,
    DROP COLUMN rango_nota_credito_id, DROP COLUMN rango_nota_credito_prefijo,
    DROP COLUMN rango_nota_debito_id, DROP COLUMN rango_nota_debito_prefijo;
DROP TABLE conexiones_factus;

ALTER TABLE productos DROP COLUMN unidad_dian;
DROP TABLE unidades_dian;
