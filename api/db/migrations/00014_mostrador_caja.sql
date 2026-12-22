-- Mostrador y caja (docs/plan-fase5-mostrador-caja.md).
--
-- La caja es el efectivo de una sucursal, por turnos (D8, D9). Todo lo que
-- entra o sale (en efectivo o en una cuenta bancaria) queda en
-- movimientos_caja, de solo inserción: el saldo nunca se guarda, se suma (D10).
-- La venta de mostrador es un documento propio, siempre de contado (D1, D6).

-- +goose Up

ALTER TABLE sucursales
    ADD COLUMN prefijo_venta text NOT NULL DEFAULT 'VM' CHECK (prefijo_venta ~ '^[A-Z0-9]{1,6}$');

ALTER TABLE consecutivos DROP CONSTRAINT consecutivos_tipo_check;
ALTER TABLE consecutivos ADD CONSTRAINT consecutivos_tipo_check
    CHECK (tipo IN ('recibo_caja', 'guia_despacho', 'venta_mostrador'));

-- En el mostrador se vende aunque el sistema diga que no hay (D3): el stock
-- puede quedar negativo hasta el siguiente conteo. Los demás movimientos
-- (stock.Registrar) siguen sin dejarlo bajar de cero.
ALTER TABLE productos DROP CONSTRAINT productos_stock_check;
ALTER TYPE motivo_movimiento_stock ADD VALUE IF NOT EXISTS 'venta_mostrador';

-- ---------------------------------------------------------------------------
-- Turnos de caja (una caja por sucursal)
-- ---------------------------------------------------------------------------

CREATE TABLE turnos_caja (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id  bigint NOT NULL,
    base         bigint NOT NULL CHECK (base >= 0),  -- efectivo con que se abre
    abierto_por  bigint NOT NULL REFERENCES usuarios (id),
    abierto_en   timestamptz NOT NULL DEFAULT now(),
    -- Al cerrar: lo que debía haber (copia del cálculo), lo contado y la nota si no cuadra.
    cerrado_por  bigint REFERENCES usuarios (id),
    cerrado_en   timestamptz,
    esperado     bigint,
    contado      bigint CHECK (contado >= 0),
    nota_cierre  text,
    CONSTRAINT turnos_caja_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT turnos_caja_cierre CHECK (
        (cerrado_en IS NULL) = (cerrado_por IS NULL)
        AND (cerrado_en IS NULL) = (esperado IS NULL)
        AND (cerrado_en IS NULL) = (contado IS NULL)
    )
);

-- Un turno abierto por sucursal.
CREATE UNIQUE INDEX turnos_caja_abierto_idx ON turnos_caja (sucursal_id) WHERE cerrado_en IS NULL;
CREATE INDEX turnos_caja_sucursal_idx ON turnos_caja (sucursal_id, abierto_en DESC);

-- ---------------------------------------------------------------------------
-- Ventas de mostrador
-- ---------------------------------------------------------------------------

CREATE TABLE ventas_mostrador (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id      bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id       bigint NOT NULL,
    turno_id          bigint NOT NULL REFERENCES turnos_caja (id),
    prefijo           text NOT NULL,  -- el de la sucursal al vender
    numero            integer NOT NULL CHECK (numero >= 1),
    cliente_id        bigint REFERENCES clientes (id),  -- NULL = consumidor final
    subtotal          bigint NOT NULL CHECK (subtotal >= 0),   -- sin IVA, con los precios cobrados
    descuento         bigint NOT NULL CHECK (descuento >= 0),  -- lo negociado bajo el precio de lista (informativo)
    iva               bigint NOT NULL CHECK (iva >= 0),
    total             bigint NOT NULL CHECK (total >= 0),
    efectivo_recibido bigint CHECK (efectivo_recibido >= 0),   -- para las vueltas
    notas             text,
    anulada_en        timestamptz,
    anulada_por       bigint REFERENCES usuarios (id),
    motivo_anulacion  text,
    creado_por        bigint NOT NULL REFERENCES usuarios (id),
    creado_en         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (sucursal_id, numero),
    CONSTRAINT ventas_mostrador_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT ventas_mostrador_anulacion CHECK (
        (anulada_en IS NULL) = (motivo_anulacion IS NULL) AND (anulada_en IS NULL) = (anulada_por IS NULL)
    )
);

CREATE INDEX ventas_mostrador_sucursal_idx ON ventas_mostrador (sucursal_id, creado_en DESC);
CREATE INDEX ventas_mostrador_turno_idx ON ventas_mostrador (turno_id);

-- Copia del producto al vender, como detalle_pedido.
CREATE TABLE detalle_venta_mostrador (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venta_id     bigint NOT NULL REFERENCES ventas_mostrador (id),
    producto_id  bigint NOT NULL REFERENCES productos (id),
    sku          text NOT NULL,
    nombre       text NOT NULL,
    unidad       text NOT NULL,
    cantidad     integer NOT NULL CHECK (cantidad > 0),
    precio_lista bigint CHECK (precio_lista >= 0),  -- el de la sucursal; NULL = el producto no tenía precio
    precio       bigint NOT NULL CHECK (precio >= 0),  -- el cobrado, sin IVA
    iva_pct      smallint NOT NULL CHECK (iva_pct IN (0, 5, 19)),
    base         bigint NOT NULL CHECK (base >= 0),
    iva          bigint NOT NULL CHECK (iva >= 0),
    total        bigint NOT NULL CHECK (total >= 0),
    sin_stock    boolean NOT NULL DEFAULT false,  -- se vendió con el stock en el sistema insuficiente (D3)
    -- El cajero negocia a la baja, nunca por encima del precio de la sucursal (D4).
    CONSTRAINT detalle_venta_mostrador_precio CHECK (precio_lista IS NULL OR precio <= precio_lista)
);

CREATE INDEX detalle_venta_mostrador_venta_idx ON detalle_venta_mostrador (venta_id);

-- Devoluciones (D7): algunas líneas o cantidades, en cualquier momento.
CREATE TABLE devoluciones_mostrador (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id  bigint NOT NULL,
    venta_id     bigint NOT NULL REFERENCES ventas_mostrador (id),
    total        bigint NOT NULL CHECK (total > 0),
    motivo       text NOT NULL,
    creado_por   bigint NOT NULL REFERENCES usuarios (id),
    creado_en    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT devoluciones_mostrador_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id)
);

CREATE INDEX devoluciones_mostrador_venta_idx ON devoluciones_mostrador (venta_id);

CREATE TABLE detalle_devolucion_mostrador (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    devolucion_id bigint NOT NULL REFERENCES devoluciones_mostrador (id),
    detalle_id    bigint NOT NULL REFERENCES detalle_venta_mostrador (id),
    cantidad      integer NOT NULL CHECK (cantidad > 0),
    total         bigint NOT NULL CHECK (total >= 0)
);

CREATE INDEX detalle_devolucion_mostrador_detalle_idx ON detalle_devolucion_mostrador (detalle_id);

-- El stock que sale o vuelve por el mostrador se liga a su venta.
ALTER TABLE movimientos_stock ADD COLUMN venta_mostrador_id bigint REFERENCES ventas_mostrador (id);

-- ---------------------------------------------------------------------------
-- Egresos, otros ingresos y traslados
-- ---------------------------------------------------------------------------

CREATE TABLE categorias_egreso (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    nombre       text NOT NULL,
    activa       boolean NOT NULL DEFAULT true,
    creado_en    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, proveedor_id)
);

CREATE UNIQUE INDEX categorias_egreso_nombre_idx ON categorias_egreso (proveedor_id, lower(nombre));

CREATE TABLE egresos (
    id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id           bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id            bigint NOT NULL,
    fecha                  date NOT NULL,
    valor                  bigint NOT NULL CHECK (valor > 0),
    medio                  text NOT NULL CHECK (medio IN ('efectivo', 'transferencia')),
    cuenta_bancaria_id     bigint,
    turno_id               bigint REFERENCES turnos_caja (id),
    categoria_id           bigint NOT NULL,
    deducible              boolean NOT NULL,
    beneficiario           text NOT NULL,
    beneficiario_documento text,
    concepto               text NOT NULL,
    adjunto                text,  -- clave del soporte en el almacenamiento privado
    anulado_en             timestamptz,
    anulado_por            bigint REFERENCES usuarios (id),
    motivo_anulacion       text,
    creado_por             bigint NOT NULL REFERENCES usuarios (id),
    creado_en              timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT egresos_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT egresos_cuenta_fk FOREIGN KEY (cuenta_bancaria_id, proveedor_id) REFERENCES cuentas_bancarias (id, proveedor_id),
    CONSTRAINT egresos_categoria_fk FOREIGN KEY (categoria_id, proveedor_id) REFERENCES categorias_egreso (id, proveedor_id),
    CONSTRAINT egresos_medio CHECK ((medio = 'transferencia') = (cuenta_bancaria_id IS NOT NULL)),
    CONSTRAINT egresos_anulacion CHECK (
        (anulado_en IS NULL) = (motivo_anulacion IS NULL) AND (anulado_en IS NULL) = (anulado_por IS NULL)
    )
);

CREATE INDEX egresos_sucursal_idx ON egresos (sucursal_id, fecha DESC);

CREATE TABLE ingresos_caja (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id       bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id        bigint NOT NULL,
    fecha              date NOT NULL,
    valor              bigint NOT NULL CHECK (valor > 0),
    medio              text NOT NULL CHECK (medio IN ('efectivo', 'transferencia')),
    cuenta_bancaria_id bigint,
    turno_id           bigint REFERENCES turnos_caja (id),
    concepto           text NOT NULL,
    anulado_en         timestamptz,
    anulado_por        bigint REFERENCES usuarios (id),
    motivo_anulacion   text,
    creado_por         bigint NOT NULL REFERENCES usuarios (id),
    creado_en          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ingresos_caja_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT ingresos_caja_cuenta_fk FOREIGN KEY (cuenta_bancaria_id, proveedor_id) REFERENCES cuentas_bancarias (id, proveedor_id),
    CONSTRAINT ingresos_caja_medio CHECK ((medio = 'transferencia') = (cuenta_bancaria_id IS NOT NULL)),
    CONSTRAINT ingresos_caja_anulacion CHECK (
        (anulado_en IS NULL) = (motivo_anulacion IS NULL) AND (anulado_en IS NULL) = (anulado_por IS NULL)
    )
);

CREATE INDEX ingresos_caja_sucursal_idx ON ingresos_caja (sucursal_id, fecha DESC);

-- Consignar el efectivo en una cuenta o retirarlo (D17). Un error se corrige con el traslado contrario.
CREATE TABLE traslados_caja (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id       bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id        bigint NOT NULL,
    turno_id           bigint NOT NULL REFERENCES turnos_caja (id),
    cuenta_bancaria_id bigint NOT NULL,
    sentido            text NOT NULL CHECK (sentido IN ('consignacion', 'retiro')),
    valor              bigint NOT NULL CHECK (valor > 0),
    nota               text,
    creado_por         bigint NOT NULL REFERENCES usuarios (id),
    creado_en          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT traslados_caja_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT traslados_caja_cuenta_fk FOREIGN KEY (cuenta_bancaria_id, proveedor_id) REFERENCES cuentas_bancarias (id, proveedor_id)
);

-- ---------------------------------------------------------------------------
-- Movimientos de caja (solo inserción)
-- ---------------------------------------------------------------------------

CREATE TABLE movimientos_caja (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id       bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id        bigint NOT NULL,
    -- efectivo: en el turno de la caja; transferencia: en una cuenta bancaria
    -- (con el turno abierto en ese momento, si había, para el cierre).
    medio              text NOT NULL CHECK (medio IN ('efectivo', 'transferencia')),
    turno_id           bigint REFERENCES turnos_caja (id),
    cuenta_bancaria_id bigint,
    valor              bigint NOT NULL CHECK (valor <> 0),  -- + entra, - sale
    origen             text NOT NULL CHECK (origen IN (
        'venta', 'anulacion_venta', 'devolucion', 'recibo', 'anulacion_recibo', 'cobro_pedido',
        'ingreso', 'anulacion_ingreso', 'egreso', 'anulacion_egreso', 'traslado', 'saldo_inicial'
    )),
    fecha              date NOT NULL,  -- día en Colombia
    venta_id           bigint REFERENCES ventas_mostrador (id),
    devolucion_id      bigint REFERENCES devoluciones_mostrador (id),
    recibo_id          bigint REFERENCES recibos_caja (id),
    subpedido_id       bigint REFERENCES pedidos_proveedor (id),
    ingreso_id         bigint REFERENCES ingresos_caja (id),
    egreso_id          bigint REFERENCES egresos (id),
    traslado_id        bigint REFERENCES traslados_caja (id),
    creado_por         bigint NOT NULL REFERENCES usuarios (id),
    creado_en          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT movimientos_caja_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT movimientos_caja_cuenta_fk FOREIGN KEY (cuenta_bancaria_id, proveedor_id) REFERENCES cuentas_bancarias (id, proveedor_id),
    CONSTRAINT movimientos_caja_medio CHECK (
        (medio = 'efectivo' AND turno_id IS NOT NULL AND cuenta_bancaria_id IS NULL)
        OR (medio = 'transferencia' AND cuenta_bancaria_id IS NOT NULL)
    ),
    -- Cada origen dice de qué documento viene, y en qué sentido mueve el dinero.
    CONSTRAINT movimientos_caja_documento CHECK (
        (origen NOT IN ('venta', 'anulacion_venta') OR venta_id IS NOT NULL)
        AND (origen <> 'devolucion' OR devolucion_id IS NOT NULL)
        AND (origen NOT IN ('recibo', 'anulacion_recibo') OR recibo_id IS NOT NULL)
        AND (origen <> 'cobro_pedido' OR subpedido_id IS NOT NULL)
        AND (origen NOT IN ('ingreso', 'anulacion_ingreso') OR ingreso_id IS NOT NULL)
        AND (origen NOT IN ('egreso', 'anulacion_egreso') OR egreso_id IS NOT NULL)
        AND (origen <> 'traslado' OR traslado_id IS NOT NULL)
        AND (origen <> 'saldo_inicial' OR medio = 'transferencia')
    ),
    CONSTRAINT movimientos_caja_signo CHECK (
        (origen IN ('venta', 'recibo', 'cobro_pedido', 'ingreso', 'anulacion_egreso') AND valor > 0)
        OR (origen IN ('anulacion_venta', 'devolucion', 'anulacion_recibo', 'anulacion_ingreso', 'egreso') AND valor < 0)
        OR origen IN ('traslado', 'saldo_inicial')
    )
);

CREATE INDEX movimientos_caja_sucursal_idx ON movimientos_caja (sucursal_id, creado_en DESC);
CREATE INDEX movimientos_caja_turno_idx ON movimientos_caja (turno_id) WHERE turno_id IS NOT NULL;
CREATE INDEX movimientos_caja_cuenta_idx ON movimientos_caja (cuenta_bancaria_id) WHERE cuenta_bancaria_id IS NOT NULL;
-- Un saldo inicial por cuenta bancaria (D11).
CREATE UNIQUE INDEX movimientos_caja_saldo_inicial_idx ON movimientos_caja (cuenta_bancaria_id) WHERE origen = 'saldo_inicial';

CREATE TRIGGER movimientos_caja_sin_cambios
    BEFORE UPDATE OR DELETE ON movimientos_caja
    FOR EACH ROW EXECUTE FUNCTION cartera_inmutable();

-- Categorías de egreso de partida para las cuentas que ya existen (las nuevas, al registrarse).
INSERT INTO categorias_egreso (proveedor_id, nombre)
SELECT p.id, c.nombre
FROM proveedores p
CROSS JOIN (VALUES ('Arriendo'), ('Servicios públicos'), ('Transporte'), ('Nómina'), ('Compras de mercancía'),
                   ('Pagos a proveedores'), ('Mantenimiento'), ('Papelería y aseo'), ('Impuestos'), ('Otros')) AS c (nombre);

-- ---------------------------------------------------------------------------
-- Permisos: módulos Mostrador y Caja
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
    'caja:ver', 'caja:gestionar'
]::text[]);

-- Los perfiles de partida ganan los módulos, solo si nadie los editó.
UPDATE perfiles_permiso SET permisos = permisos || ARRAY['mostrador:ver', 'mostrador:vender', 'caja:ver'], actualizado_en = now()
WHERE nombre = 'Cajero' AND permisos = ARRAY['productos:ver', 'stock:ver', 'cartera:ver', 'cartera:gestionar'];
UPDATE perfiles_permiso SET permisos = permisos || ARRAY['mostrador:ver', 'caja:ver'], actualizado_en = now()
WHERE nombre = 'Contador' AND permisos = ARRAY['pedidos:ver', 'clientes:ver', 'stock:ver', 'bonos:ver'];

-- +goose Down

UPDATE perfiles_permiso SET permisos = array_remove(array_remove(array_remove(array_remove(
    permisos, 'mostrador:ver'), 'mostrador:vender'), 'caja:ver'), 'caja:gestionar');
ALTER TABLE perfiles_permiso DROP CONSTRAINT perfiles_permiso_asignables;
ALTER TABLE perfiles_permiso ADD CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
    'pedidos:ver', 'pedidos:gestionar',
    'productos:ver', 'productos:editar',
    'stock:ver', 'stock:ajustar',
    'clientes:ver', 'clientes:administrar',
    'bonos:ver', 'bonos:administrar',
    'cartera:ver', 'cartera:gestionar',
    'despachos:ver', 'despachos:gestionar'
]::text[]);

DROP TABLE movimientos_caja;
DROP TABLE traslados_caja;
DROP TABLE ingresos_caja;
DROP TABLE egresos;
DROP TABLE categorias_egreso;
ALTER TABLE movimientos_stock DROP COLUMN venta_mostrador_id;
DROP TABLE detalle_devolucion_mostrador;
DROP TABLE devoluciones_mostrador;
DROP TABLE detalle_venta_mostrador;
DROP TABLE ventas_mostrador;
DROP TABLE turnos_caja;

-- Los movimientos 'venta_mostrador' se quedan como historia: Postgres no quita
-- valores de un enum. El CHECK vuelve sin validar las filas negativas que haya.
ALTER TABLE productos ADD CONSTRAINT productos_stock_check CHECK (stock >= 0) NOT VALID;

DELETE FROM consecutivos WHERE tipo = 'venta_mostrador';
ALTER TABLE consecutivos DROP CONSTRAINT consecutivos_tipo_check;
ALTER TABLE consecutivos ADD CONSTRAINT consecutivos_tipo_check CHECK (tipo IN ('recibo_caja', 'guia_despacho'));

ALTER TABLE sucursales DROP COLUMN prefijo_venta;
