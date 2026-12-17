-- Cartera, recibos de caja y saldo a favor (docs/plan-fase3-cartera.md).
--
-- La cuenta por cobrar nace del subpedido confirmado A CRÉDITO (no de la
-- factura: hay ventas que nunca se facturan electrónicamente). Vence a partir
-- de la ENTREGA. El contado no crea cuenta por cobrar.
--
-- El saldo nunca se guarda: total + movimientos. Los movimientos (de cartera y
-- de saldo a favor) son de solo inserción; un error se corrige con una reversión.
-- Que un saldo no quede negativo lo garantiza la API bloqueando las filas
-- (FOR UPDATE) antes de registrar un abono.

-- +goose Up

-- ---------------------------------------------------------------------------
-- Configuración por sucursal y forma de pago del pedido
-- ---------------------------------------------------------------------------

ALTER TABLE sucursales
    -- Prefijo del recibo de caja (RC-0001). Configurable por sucursal.
    ADD COLUMN prefijo_recibo text NOT NULL DEFAULT 'RC' CHECK (prefijo_recibo ~ '^[A-Z0-9]{1,6}$'),
    -- Hasta esta fecha la cartera vive en Siscontri (se importa como saldo inicial).
    ADD COLUMN fecha_corte_cartera date;

ALTER TABLE pedidos_proveedor
    -- Se fija al confirmar. NULL = confirmado antes de la fase 3 (o aún sin confirmar).
    ADD COLUMN forma_pago text CHECK (forma_pago IN ('contado', 'credito'));

-- ---------------------------------------------------------------------------
-- Cuentas bancarias (de toda la cuenta o de una sucursal)
-- ---------------------------------------------------------------------------

CREATE TABLE cuentas_bancarias (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id  bigint,  -- NULL = la usan todas las sucursales de la cuenta
    banco        text NOT NULL,
    tipo         text NOT NULL CHECK (tipo IN ('ahorros', 'corriente')),
    -- En recibos y en la tienda solo se muestran los últimos 4 dígitos.
    numero       text NOT NULL CHECK (numero ~ '^[0-9]{4,20}$'),
    titular      text NOT NULL,
    activa       boolean NOT NULL DEFAULT true,
    creado_en    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, proveedor_id),
    UNIQUE (proveedor_id, banco, numero),
    CONSTRAINT cuentas_bancarias_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id)
);

-- ---------------------------------------------------------------------------
-- Consecutivos por sucursal (sin huecos: se bloquea la fila al asignar)
-- ---------------------------------------------------------------------------

CREATE TABLE consecutivos (
    sucursal_id bigint NOT NULL REFERENCES sucursales (id),
    tipo        text NOT NULL CHECK (tipo IN ('recibo_caja')),
    siguiente   integer NOT NULL DEFAULT 1 CHECK (siguiente >= 1),
    PRIMARY KEY (sucursal_id, tipo)
);

-- ---------------------------------------------------------------------------
-- Cuentas por cobrar
-- ---------------------------------------------------------------------------

CREATE TABLE cuentas_por_cobrar (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id        bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id         bigint NOT NULL,
    cliente_id          bigint NOT NULL REFERENCES clientes (id),
    -- pedido: nace al confirmar a crédito. saldo_inicial: cartera importada de Siscontri.
    origen              text NOT NULL CHECK (origen IN ('pedido', 'saldo_inicial')),
    pedido_proveedor_id bigint UNIQUE REFERENCES pedidos_proveedor (id),
    numero_externo      text,  -- número de la factura en Siscontri (saldo inicial)
    fecha               date NOT NULL,  -- confirmación del pedido o fecha de la factura importada
    plazo_dias          integer CHECK (plazo_dias BETWEEN 1 AND 365),
    entregado_en        date,
    vence_en            date,  -- NULL = por entregar
    -- Totales congelados (el saldo inicial solo trae total = saldo pendiente).
    subtotal            bigint NOT NULL CHECK (subtotal >= 0),
    descuento           bigint NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    iva                 bigint NOT NULL DEFAULT 0 CHECK (iva >= 0),
    total               bigint NOT NULL CHECK (total > 0),
    -- Factura electrónica (fases 6 y 7), si la venta se factura. Sin FK hasta que exista la tabla.
    factura_id          bigint,
    anulada_en          timestamptz,
    anulada_por         bigint REFERENCES usuarios (id),
    motivo_anulacion    text,
    creado_por          bigint REFERENCES usuarios (id),
    creado_en           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT cuentas_por_cobrar_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT cuentas_por_cobrar_total CHECK (total = subtotal - descuento + iva),
    CONSTRAINT cuentas_por_cobrar_origen CHECK (
        (origen = 'pedido' AND pedido_proveedor_id IS NOT NULL AND plazo_dias IS NOT NULL AND numero_externo IS NULL
            -- Por entregar (sin vencimiento) o entregada (vence entrega + plazo).
            AND ((entregado_en IS NULL AND vence_en IS NULL) OR vence_en = entregado_en + plazo_dias))
        OR (origen = 'saldo_inicial' AND pedido_proveedor_id IS NULL AND numero_externo IS NOT NULL AND vence_en IS NOT NULL)
    ),
    CONSTRAINT cuentas_por_cobrar_anulacion CHECK (
        (anulada_en IS NULL) = (motivo_anulacion IS NULL) AND (anulada_en IS NULL) = (anulada_por IS NULL)
    )
);

CREATE INDEX cuentas_por_cobrar_cliente_idx ON cuentas_por_cobrar (sucursal_id, cliente_id) WHERE anulada_en IS NULL;
CREATE INDEX cuentas_por_cobrar_vence_idx ON cuentas_por_cobrar (sucursal_id, vence_en) WHERE anulada_en IS NULL;
-- La misma factura de Siscontri no se importa dos veces en una sucursal.
CREATE UNIQUE INDEX cuentas_por_cobrar_externo_key ON cuentas_por_cobrar (sucursal_id, numero_externo)
    WHERE numero_externo IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Recibos de caja
-- ---------------------------------------------------------------------------

CREATE TABLE recibos_caja (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id       bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id        bigint NOT NULL,
    cliente_id         bigint NOT NULL REFERENCES clientes (id),
    prefijo            text NOT NULL,  -- el de la sucursal al emitirlo
    numero             integer NOT NULL CHECK (numero >= 1),
    fecha              date NOT NULL,  -- fecha del pago (puede ser anterior al registro)
    valor              bigint NOT NULL CHECK (valor > 0),
    medio              text NOT NULL CHECK (medio IN ('efectivo', 'transferencia')),
    cuenta_bancaria_id bigint,
    referencia         text,
    notas              text,
    anulado_en         timestamptz,
    anulado_por        bigint REFERENCES usuarios (id),
    motivo_anulacion   text,
    creado_por         bigint NOT NULL REFERENCES usuarios (id),
    creado_en          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (sucursal_id, numero),
    CONSTRAINT recibos_caja_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT recibos_caja_cuenta_fk FOREIGN KEY (cuenta_bancaria_id, proveedor_id) REFERENCES cuentas_bancarias (id, proveedor_id),
    -- La transferencia dice a qué cuenta entró; el efectivo no lleva cuenta.
    CONSTRAINT recibos_caja_medio CHECK ((medio = 'transferencia') = (cuenta_bancaria_id IS NOT NULL)),
    CONSTRAINT recibos_caja_anulacion CHECK (
        (anulado_en IS NULL) = (motivo_anulacion IS NULL) AND (anulado_en IS NULL) = (anulado_por IS NULL)
    )
);

CREATE INDEX recibos_caja_cliente_idx ON recibos_caja (sucursal_id, cliente_id, fecha DESC);

-- ---------------------------------------------------------------------------
-- Movimientos de cartera (solo inserción)
-- ---------------------------------------------------------------------------

CREATE TABLE movimientos_cartera (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cuenta_id  bigint NOT NULL REFERENCES cuentas_por_cobrar (id),
    tipo       text NOT NULL CHECK (tipo IN ('abono', 'reversion_abono', 'aplicacion_saldo_favor', 'reversion_aplicacion')),
    -- Negativo baja el saldo (abono, aplicación); positivo lo sube (reversiones).
    monto      bigint NOT NULL,
    recibo_id  bigint REFERENCES recibos_caja (id),
    creado_por bigint REFERENCES usuarios (id),
    creado_en  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT movimientos_cartera_signo CHECK (
        (tipo IN ('abono', 'aplicacion_saldo_favor') AND monto < 0)
        OR (tipo IN ('reversion_abono', 'reversion_aplicacion') AND monto > 0)
    ),
    -- Un abono (o su reversión) siempre viene de un recibo.
    CONSTRAINT movimientos_cartera_recibo CHECK (tipo NOT IN ('abono', 'reversion_abono') OR recibo_id IS NOT NULL)
);

CREATE INDEX movimientos_cartera_cuenta_idx ON movimientos_cartera (cuenta_id);
CREATE INDEX movimientos_cartera_recibo_idx ON movimientos_cartera (recibo_id) WHERE recibo_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Saldo a favor (solo inserción), por cliente y sucursal
-- ---------------------------------------------------------------------------

CREATE TABLE movimientos_saldo_favor (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id  bigint NOT NULL,
    cliente_id   bigint NOT NULL REFERENCES clientes (id),
    tipo         text NOT NULL CHECK (tipo IN ('excedente', 'anticipo', 'aplicacion', 'devolucion', 'saldo_inicial', 'reversion')),
    -- Positivo suma al saldo a favor; negativo lo usa o lo devuelve. La reversión puede ir en los dos sentidos.
    monto        bigint NOT NULL CHECK (monto <> 0),
    recibo_id    bigint REFERENCES recibos_caja (id),
    cuenta_id    bigint REFERENCES cuentas_por_cobrar (id),
    nota         text,
    creado_por   bigint REFERENCES usuarios (id),
    creado_en    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT movimientos_saldo_favor_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT movimientos_saldo_favor_signo CHECK (
        (tipo IN ('excedente', 'anticipo', 'saldo_inicial') AND monto > 0)
        OR (tipo IN ('aplicacion', 'devolucion') AND monto < 0)
        OR tipo = 'reversion'
    ),
    CONSTRAINT movimientos_saldo_favor_aplicacion CHECK (tipo <> 'aplicacion' OR cuenta_id IS NOT NULL)
);

CREATE INDEX movimientos_saldo_favor_cliente_idx ON movimientos_saldo_favor (sucursal_id, cliente_id);

-- +goose StatementBegin
CREATE FUNCTION cartera_inmutable() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '% es de solo inserción', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER movimientos_cartera_sin_cambios
    BEFORE UPDATE OR DELETE ON movimientos_cartera
    FOR EACH ROW EXECUTE FUNCTION cartera_inmutable();

CREATE TRIGGER movimientos_saldo_favor_sin_cambios
    BEFORE UPDATE OR DELETE ON movimientos_saldo_favor
    FOR EACH ROW EXECUTE FUNCTION cartera_inmutable();

-- ---------------------------------------------------------------------------
-- Permisos: módulo Cartera
-- ---------------------------------------------------------------------------

ALTER TABLE perfiles_permiso DROP CONSTRAINT perfiles_permiso_asignables;
ALTER TABLE perfiles_permiso ADD CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
    'pedidos:ver', 'pedidos:gestionar',
    'productos:ver', 'productos:editar',
    'stock:ver', 'stock:ajustar',
    'clientes:ver', 'clientes:administrar',
    'bonos:ver', 'bonos:administrar',
    'cartera:ver', 'cartera:gestionar'
]::text[]);

-- Los perfiles de partida "Cartera" y "Cajero" ganan el módulo, solo si nadie
-- los ha cambiado (siguen con los permisos con que se crearon).
UPDATE perfiles_permiso SET permisos = permisos || ARRAY['cartera:ver', 'cartera:gestionar'], actualizado_en = now()
WHERE (nombre = 'Cartera' AND permisos = ARRAY['clientes:ver', 'pedidos:ver'])
   OR (nombre = 'Cajero' AND permisos = ARRAY['productos:ver', 'stock:ver']);

-- +goose Down

UPDATE perfiles_permiso SET permisos = array_remove(array_remove(permisos, 'cartera:ver'), 'cartera:gestionar');
ALTER TABLE perfiles_permiso DROP CONSTRAINT perfiles_permiso_asignables;
ALTER TABLE perfiles_permiso ADD CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
    'pedidos:ver', 'pedidos:gestionar',
    'productos:ver', 'productos:editar',
    'stock:ver', 'stock:ajustar',
    'clientes:ver', 'clientes:administrar',
    'bonos:ver', 'bonos:administrar'
]::text[]);

DROP TABLE movimientos_saldo_favor;
DROP TABLE movimientos_cartera;
DROP FUNCTION cartera_inmutable();
DROP TABLE recibos_caja;
DROP TABLE cuentas_por_cobrar;
DROP TABLE consecutivos;
DROP TABLE cuentas_bancarias;

ALTER TABLE pedidos_proveedor DROP COLUMN forma_pago;
ALTER TABLE sucursales DROP COLUMN fecha_corte_cartera, DROP COLUMN prefijo_recibo;
