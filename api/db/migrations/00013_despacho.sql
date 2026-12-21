-- Guía de despacho (docs/plan-fase4-despacho.md).
--
-- Una guía vigente por subpedido confirmado, numerada por sucursal (GD-0001).
-- Es un documento fijo: al generarla se copian (en `datos`) el cliente, la
-- dirección, las líneas y los totales, para que imprimirla otro día dé lo
-- mismo. Generarla no cambia el estado del pedido.
--
-- El enlace externo (para un transportista sin cuenta) guarda solo el hash de
-- su token, como las sesiones y las invitaciones.

-- +goose Up

ALTER TABLE sucursales
    ADD COLUMN prefijo_guia text NOT NULL DEFAULT 'GD' CHECK (prefijo_guia ~ '^[A-Z0-9]{1,6}$');

ALTER TABLE consecutivos DROP CONSTRAINT consecutivos_tipo_check;
ALTER TABLE consecutivos ADD CONSTRAINT consecutivos_tipo_check CHECK (tipo IN ('recibo_caja', 'guia_despacho'));

CREATE TABLE guias_despacho (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id       bigint NOT NULL REFERENCES proveedores (id),
    sucursal_id        bigint NOT NULL,
    subpedido_id       bigint NOT NULL REFERENCES pedidos_proveedor (id),
    prefijo            text NOT NULL,  -- el de la sucursal al generarla
    numero             integer NOT NULL CHECK (numero >= 1),
    despachador_nombre text NOT NULL,
    despachador_cedula text,
    -- Copia fija: cliente, dirección de entrega, municipio, enlace de Maps, líneas y totales.
    datos              jsonb NOT NULL,
    notas              text,
    anulada_en         timestamptz,
    anulada_por        bigint REFERENCES usuarios (id),
    motivo_anulacion   text,
    creado_por         bigint NOT NULL REFERENCES usuarios (id),
    creado_en          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (sucursal_id, numero),
    CONSTRAINT guias_despacho_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    CONSTRAINT guias_despacho_anulacion CHECK (
        (anulada_en IS NULL) = (motivo_anulacion IS NULL) AND (anulada_en IS NULL) = (anulada_por IS NULL)
    )
);

-- Una guía vigente por subpedido.
CREATE UNIQUE INDEX guias_despacho_vigente_idx ON guias_despacho (subpedido_id) WHERE anulada_en IS NULL;
CREATE INDEX guias_despacho_sucursal_idx ON guias_despacho (sucursal_id, creado_en DESC);

-- Enlace externo para quien reparte sin cuenta. Deja de servir al vencer, al
-- anularse (generar otro o anular la guía) o al entregar el pedido.
CREATE TABLE enlaces_guia (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    guia_id     bigint NOT NULL REFERENCES guias_despacho (id),
    token_hash  bytea NOT NULL UNIQUE,  -- nunca se guarda el token en claro
    vence_en    timestamptz NOT NULL,
    anulado_en  timestamptz,
    creado_por  bigint NOT NULL REFERENCES usuarios (id),
    creado_en   timestamptz NOT NULL DEFAULT now()
);

-- Un enlace vigente por guía.
CREATE UNIQUE INDEX enlaces_guia_vigente_idx ON enlaces_guia (guia_id) WHERE anulado_en IS NULL;

-- ---------------------------------------------------------------------------
-- Permisos: módulo Despachos
-- ---------------------------------------------------------------------------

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

-- El perfil de partida "Despachador" gana el módulo, solo si nadie lo editó.
UPDATE perfiles_permiso SET permisos = permisos || ARRAY['despachos:ver', 'despachos:gestionar'], actualizado_en = now()
WHERE nombre = 'Despachador' AND permisos = ARRAY['pedidos:ver', 'pedidos:gestionar', 'stock:ver'];

-- +goose Down

UPDATE perfiles_permiso SET permisos = array_remove(array_remove(permisos, 'despachos:ver'), 'despachos:gestionar');
ALTER TABLE perfiles_permiso DROP CONSTRAINT perfiles_permiso_asignables;
ALTER TABLE perfiles_permiso ADD CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
    'pedidos:ver', 'pedidos:gestionar',
    'productos:ver', 'productos:editar',
    'stock:ver', 'stock:ajustar',
    'clientes:ver', 'clientes:administrar',
    'bonos:ver', 'bonos:administrar',
    'cartera:ver', 'cartera:gestionar'
]::text[]);

DROP TABLE enlaces_guia;
DROP TABLE guias_despacho;

-- Los consecutivos de guías se pierden con las guías.
DELETE FROM consecutivos WHERE tipo = 'guia_despacho';
ALTER TABLE consecutivos DROP CONSTRAINT consecutivos_tipo_check;
ALTER TABLE consecutivos ADD CONSTRAINT consecutivos_tipo_check CHECK (tipo = 'recibo_caja');

ALTER TABLE sucursales DROP COLUMN prefijo_guia;
