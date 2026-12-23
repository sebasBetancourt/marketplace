-- Intereses de mora, pérdida de bonos por mora y prueba de entrega
-- (docs/plan-fase10-mora-entrega.md).
--
-- Intereses: una propuesta abierta por cuenta vencida que una tarea recalcula;
-- nada se cobra hasta que alguien la aprueba (nota débito concepto 1 si la venta
-- tiene factura de producción; si no, un movimiento "intereses" en la cuenta).
-- Todo arranca apagado: tasa 0 y 0 días para perder el bono.

-- +goose Up

-- ---------------------------------------------------------------------------
-- Configuración de mora (D1) y tasa de usura (D2)
-- ---------------------------------------------------------------------------

ALTER TABLE sucursales
    -- En centésimas de punto mensual: 200 = 2 % mensual. 0 = no cobra intereses.
    ADD COLUMN tasa_mora_mensual integer NOT NULL DEFAULT 0 CHECK (tasa_mora_mensual BETWEEN 0 AND 1000),
    -- Días vencida para perder el bono ganado con ese pedido. 0 = no se pierde.
    ADD COLUMN dias_perdida_bono integer NOT NULL DEFAULT 0 CHECK (dias_perdida_bono BETWEEN 0 AND 365),
    -- Prueba de entrega: si es obligatoria la foto para marcar entregado.
    ADD COLUMN foto_entrega_obligatoria boolean NOT NULL DEFAULT false;

-- Tasa propia del cliente en una sucursal (sin ella, la de la sucursal).
ALTER TABLE proveedor_clientes
    ADD COLUMN tasa_mora_mensual integer CHECK (tasa_mora_mensual IS NULL OR tasa_mora_mensual BETWEEN 0 AND 1000);

-- La certifica la Superfinanciera cada mes; la registra el superadmin.
CREATE TABLE tasas_usura (
    vigente_desde date PRIMARY KEY,
    tasa_ea       integer NOT NULL CHECK (tasa_ea BETWEEN 1 AND 20000),  -- efectiva anual, centésimas de punto
    creado_por    bigint NOT NULL REFERENCES usuarios (id),
    creado_en     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Intereses de mora (D3, D4, D5)
-- ---------------------------------------------------------------------------

CREATE TABLE intereses_mora (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id    bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id     bigint NOT NULL,
    cliente_id      bigint NOT NULL REFERENCES clientes (id),
    cuenta_id       bigint NOT NULL REFERENCES cuentas_por_cobrar (id),
    desde           date NOT NULL,
    hasta           date NOT NULL,
    dias            integer NOT NULL CHECK (dias > 0),
    valor           bigint NOT NULL CHECK (valor >= 0),
    tasa_mensual    integer NOT NULL CHECK (tasa_mensual > 0),  -- la usada (la menor entre la configurada y la usura)
    estado          text NOT NULL DEFAULT 'propuesto' CHECK (estado IN ('propuesto', 'aprobado', 'descartado')),
    documento_id    bigint REFERENCES documentos_electronicos (id),  -- la nota débito, si salió con factura
    motivo_descarte text,
    resuelto_por    bigint REFERENCES usuarios (id),
    resuelto_en     timestamptz,
    creado_en       timestamptz NOT NULL DEFAULT now(),
    actualizado_en  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT intereses_mora_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT intereses_mora_periodo CHECK (hasta >= desde),
    CONSTRAINT intereses_mora_resolucion CHECK (
        (estado = 'propuesto' AND resuelto_en IS NULL)
        OR (estado = 'aprobado' AND resuelto_en IS NOT NULL)
        OR (estado = 'descartado' AND resuelto_en IS NOT NULL AND motivo_descarte IS NOT NULL)
    )
);

-- Una sola propuesta abierta por cuenta (D4).
CREATE UNIQUE INDEX intereses_mora_abierta_idx ON intereses_mora (cuenta_id) WHERE estado = 'propuesto';
CREATE INDEX intereses_mora_cuenta_idx ON intereses_mora (cuenta_id, hasta DESC);
CREATE INDEX intereses_mora_sucursal_idx ON intereses_mora (sucursal_id, estado);

-- El interés aprobado sin factura sube la misma cuenta (D5). Nunca genera interés (interés simple).
ALTER TABLE movimientos_cartera ADD COLUMN interes_id bigint REFERENCES intereses_mora (id);
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_tipo_check;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_tipo_check CHECK (tipo IN (
    'abono', 'reversion_abono', 'aplicacion_saldo_favor', 'reversion_aplicacion', 'nota_credito', 'nota_debito', 'intereses'
));
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_signo;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_signo CHECK (
    (tipo IN ('abono', 'aplicacion_saldo_favor', 'nota_credito') AND monto < 0)
    OR (tipo IN ('reversion_abono', 'reversion_aplicacion', 'nota_debito', 'intereses') AND monto > 0)
);
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_interes
    CHECK (tipo <> 'intereses' OR interes_id IS NOT NULL);

-- ---------------------------------------------------------------------------
-- Pérdida de bonos por mora (D6)
-- ---------------------------------------------------------------------------

ALTER TABLE cuentas_por_cobrar ADD COLUMN bono_perdido_en timestamptz;  -- una sola vez por cuenta
ALTER TYPE tipo_movimiento_billetera ADD VALUE IF NOT EXISTS 'perdida_por_mora';

-- ---------------------------------------------------------------------------
-- Prueba de entrega (D7)
-- ---------------------------------------------------------------------------

CREATE TABLE entregas_subpedido (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id   bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id    bigint NOT NULL,
    subpedido_id   bigint NOT NULL REFERENCES pedidos_proveedor (id),
    guia_id        bigint REFERENCES guias_despacho (id),
    foto           text,   -- clave en el almacenamiento privado (datos personales: nunca pública)
    nota           text,
    origen         text NOT NULL CHECK (origen IN ('panel', 'enlace')),
    estado         text NOT NULL CHECK (estado IN ('reportada', 'confirmada', 'rechazada')),
    creado_por     bigint REFERENCES usuarios (id),  -- NULL = el transportista por el enlace externo
    creado_en      timestamptz NOT NULL DEFAULT now(),
    resuelto_por   bigint REFERENCES usuarios (id),
    resuelto_en    timestamptz,
    motivo_rechazo text,
    CONSTRAINT entregas_subpedido_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT entregas_subpedido_origen CHECK ((origen = 'panel') = (creado_por IS NOT NULL)),
    CONSTRAINT entregas_subpedido_enlace CHECK (origen = 'panel' OR foto IS NOT NULL),
    CONSTRAINT entregas_subpedido_rechazo CHECK ((estado = 'rechazada') = (motivo_rechazo IS NOT NULL))
);

-- Una reportada pendiente y una confirmada como máximo por subpedido.
CREATE UNIQUE INDEX entregas_subpedido_reportada_idx ON entregas_subpedido (subpedido_id) WHERE estado = 'reportada';
CREATE UNIQUE INDEX entregas_subpedido_confirmada_idx ON entregas_subpedido (subpedido_id) WHERE estado = 'confirmada';
CREATE INDEX entregas_subpedido_sucursal_idx ON entregas_subpedido (sucursal_id, estado);

-- +goose Down

DROP TABLE entregas_subpedido;
-- El valor 'perdida_por_mora' del enum no se quita (Postgres no lo permite).
ALTER TABLE cuentas_por_cobrar DROP COLUMN bono_perdido_en;

-- Las filas con tipo 'intereses' impiden volver atrás (los movimientos son de solo inserción).
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_interes;
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_signo;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_signo CHECK (
    (tipo IN ('abono', 'aplicacion_saldo_favor', 'nota_credito') AND monto < 0)
    OR (tipo IN ('reversion_abono', 'reversion_aplicacion', 'nota_debito') AND monto > 0)
);
ALTER TABLE movimientos_cartera DROP CONSTRAINT movimientos_cartera_tipo_check;
ALTER TABLE movimientos_cartera ADD CONSTRAINT movimientos_cartera_tipo_check CHECK (tipo IN (
    'abono', 'reversion_abono', 'aplicacion_saldo_favor', 'reversion_aplicacion', 'nota_credito', 'nota_debito'
));
ALTER TABLE movimientos_cartera DROP COLUMN interes_id;

DROP TABLE intereses_mora;
DROP TABLE tasas_usura;
ALTER TABLE proveedor_clientes DROP COLUMN tasa_mora_mensual;
ALTER TABLE sucursales DROP COLUMN foto_entrega_obligatoria, DROP COLUMN dias_perdida_bono, DROP COLUMN tasa_mora_mensual;
