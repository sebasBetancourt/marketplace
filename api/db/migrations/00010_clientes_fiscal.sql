-- Datos fiscales del cliente, condiciones comerciales por sucursal e
-- invitaciones a la tienda (docs/plan-fase2-clientes.md).
--
-- Los datos fiscales son de la ferretería y se comparten entre cuentas (como el
-- resto de `clientes`). Las condiciones (contado o crédito, plazo, cupo y
-- bloqueo) son de la relación sucursal–cliente (`proveedor_clientes`).
-- Los campos siguen lo que pide Factus para facturar (fase 6).

-- +goose Up

-- Municipios de Colombia (DIVIPOLA del DANE). Los datos se cargan en 00011.
CREATE TABLE municipios (
    codigo              char(5) PRIMARY KEY CHECK (codigo ~ '^[0-9]{5}$'),
    nombre              text NOT NULL,
    departamento_codigo char(2) NOT NULL CHECK (departamento_codigo ~ '^[0-9]{2}$'),
    departamento        text NOT NULL
);

CREATE INDEX municipios_nombre_trgm_idx ON municipios USING gin (nombre gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Datos fiscales (todos opcionales: los clientes existentes no los tienen)
-- ---------------------------------------------------------------------------

ALTER TABLE clientes
    -- Factus legal_organization_code: 1 jurídica, 2 natural.
    ADD COLUMN tipo_persona text CHECK (tipo_persona IN ('juridica', 'natural')),
    -- Factus identification_document_code: 13 cédula, 22 cédula de extranjería,
    -- 31 NIT, 41 pasaporte, 42 documento extranjero, 47 PEP, 48 PPT.
    -- `nit` guarda el número del documento (sin DV), sea NIT o cédula.
    ADD COLUMN tipo_documento text CHECK (tipo_documento IN ('13', '22', '31', '41', '42', '47', '48')),
    -- Dígito de verificación (solo NIT). Lo calcula la API al guardar.
    ADD COLUMN dv smallint CHECK (dv BETWEEN 0 AND 9),
    ADD COLUMN nombre_comercial text,
    -- Factus responsibilities. R-99-PN = no aplica (no se combina con otras).
    ADD COLUMN responsabilidades text[] NOT NULL DEFAULT '{R-99-PN}',
    -- Factus tribute_code: 01 IVA, ZZ no aplica.
    ADD COLUMN tributo text NOT NULL DEFAULT 'ZZ' CHECK (tributo IN ('01', 'ZZ')),
    ADD COLUMN municipio_codigo char(5) REFERENCES municipios (codigo),
    ADD COLUMN email_facturacion text,
    -- Ubicación del local, para el enlace de Google Maps de la guía de despacho.
    ADD COLUMN latitud numeric(9, 6),
    ADD COLUMN longitud numeric(9, 6),
    ADD COLUMN fiscal_actualizado_en timestamptz,
    ADD COLUMN fiscal_actualizado_por bigint REFERENCES usuarios (id),
    ADD CONSTRAINT clientes_responsabilidades_validas CHECK (
        responsabilidades <@ ARRAY['O-13', 'O-15', 'O-23', 'O-47', 'R-99-PN']::text[]
        AND cardinality(responsabilidades) >= 1
        AND (NOT ('R-99-PN' = ANY (responsabilidades)) OR cardinality(responsabilidades) = 1)
    ),
    ADD CONSTRAINT clientes_dv_solo_nit CHECK (dv IS NULL OR tipo_documento = '31'),
    ADD CONSTRAINT clientes_ubicacion_completa CHECK ((latitud IS NULL) = (longitud IS NULL)),
    -- Colombia con margen: atrapa coordenadas invertidas.
    ADD CONSTRAINT clientes_ubicacion_rango CHECK (
        latitud IS NULL OR (latitud BETWEEN -5 AND 14 AND longitud BETWEEN -82 AND -66)
    );

-- Los que ya tienen número quedan como NIT (así se registraban hasta hoy).
UPDATE clientes SET tipo_documento = '31' WHERE nit IS NOT NULL;

-- Único por tipo y número (una cédula y un NIT pueden coincidir en número). Un
-- número sin tipo cuenta como NIT, para no abrir duplicados mientras se completa.
ALTER TABLE clientes DROP CONSTRAINT clientes_nit_key;
CREATE UNIQUE INDEX clientes_documento_key ON clientes (coalesce(tipo_documento, '31'), nit) WHERE nit IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Condiciones comerciales por sucursal
-- ---------------------------------------------------------------------------

ALTER TABLE proveedor_clientes
    ADD COLUMN forma_pago text NOT NULL DEFAULT 'contado' CHECK (forma_pago IN ('contado', 'credito')),
    ADD COLUMN plazo_dias integer CHECK (plazo_dias BETWEEN 1 AND 365),
    -- NULL = sin cupo.
    ADD COLUMN cupo bigint CHECK (cupo >= 0),
    -- Bloqueo manual para pedidos nuevos (nunca automático).
    ADD COLUMN bloqueado_en timestamptz,
    ADD COLUMN bloqueado_por bigint REFERENCES usuarios (id),
    ADD COLUMN motivo_bloqueo text,
    ADD CONSTRAINT proveedor_clientes_credito_con_plazo CHECK (forma_pago = 'contado' OR plazo_dias IS NOT NULL),
    ADD CONSTRAINT proveedor_clientes_bloqueo_completo CHECK ((bloqueado_en IS NULL) = (motivo_bloqueo IS NULL));

ALTER TABLE sucursales
    ADD COLUMN plazo_credito_defecto integer NOT NULL DEFAULT 30 CHECK (plazo_credito_defecto BETWEEN 1 AND 365);

-- ---------------------------------------------------------------------------
-- Invitaciones a la tienda (D10): enlace de un solo uso para que una
-- ferretería registrada sin cuenta cree la suya, ligada a su ficha.
-- ---------------------------------------------------------------------------

CREATE TABLE invitaciones_cliente (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cliente_id   bigint NOT NULL REFERENCES clientes (id),
    proveedor_id bigint NOT NULL REFERENCES proveedores (id),
    creado_por   bigint NOT NULL REFERENCES usuarios (id),
    token_hash   bytea NOT NULL UNIQUE,  -- nunca se guarda el token en claro
    vence_en     timestamptz NOT NULL,
    usada_en     timestamptz,
    usuario_id   bigint REFERENCES usuarios (id),  -- la cuenta que se creó con ella
    anulada_en   timestamptz,                      -- al generar otra para el mismo cliente
    creado_en    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT invitaciones_cliente_uso CHECK ((usada_en IS NULL) = (usuario_id IS NULL))
);

-- Una sola invitación vigente por ferretería.
CREATE UNIQUE INDEX invitaciones_cliente_vigente_idx ON invitaciones_cliente (cliente_id)
    WHERE usada_en IS NULL AND anulada_en IS NULL;

-- +goose Down

DROP TABLE invitaciones_cliente;

ALTER TABLE sucursales DROP COLUMN plazo_credito_defecto;

ALTER TABLE proveedor_clientes
    DROP CONSTRAINT proveedor_clientes_bloqueo_completo,
    DROP CONSTRAINT proveedor_clientes_credito_con_plazo,
    DROP COLUMN motivo_bloqueo,
    DROP COLUMN bloqueado_por,
    DROP COLUMN bloqueado_en,
    DROP COLUMN cupo,
    DROP COLUMN plazo_dias,
    DROP COLUMN forma_pago;

-- Solo se puede volver a UNIQUE (nit) si no hay dos documentos de distinto tipo con el mismo número.
DROP INDEX clientes_documento_key;
ALTER TABLE clientes ADD CONSTRAINT clientes_nit_key UNIQUE (nit);

ALTER TABLE clientes
    DROP CONSTRAINT clientes_ubicacion_rango,
    DROP CONSTRAINT clientes_ubicacion_completa,
    DROP CONSTRAINT clientes_dv_solo_nit,
    DROP CONSTRAINT clientes_responsabilidades_validas,
    DROP COLUMN fiscal_actualizado_por,
    DROP COLUMN fiscal_actualizado_en,
    DROP COLUMN longitud,
    DROP COLUMN latitud,
    DROP COLUMN email_facturacion,
    DROP COLUMN municipio_codigo,
    DROP COLUMN tributo,
    DROP COLUMN responsabilidades,
    DROP COLUMN nombre_comercial,
    DROP COLUMN dv,
    DROP COLUMN tipo_documento,
    DROP COLUMN tipo_persona;

DROP TABLE municipios;
