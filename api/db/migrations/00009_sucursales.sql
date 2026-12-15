-- Sucursales y perfiles de permisos (docs/plan-fase1-sucursales.md).
--
-- proveedores  = la cuenta (dueño, usuarios, estado, suspensión).
-- sucursales   = el vendedor en la tienda y la unidad que divide catálogo,
--                stock, pedidos, clientes y bonos.
--
-- proveedor_id se queda en todas las tablas; sucursal_id se agrega con una
-- llave foránea compuesta (sucursal_id, proveedor_id) para que la base de
-- datos impida un registro en la sucursal de otra cuenta.
--
-- Cada cuenta existente queda con una sucursal Principal que hereda su slug:
-- las URL de la tienda siguen funcionando.

-- +goose Up

CREATE TABLE sucursales (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id        bigint NOT NULL REFERENCES proveedores (id),
    nombre              text NOT NULL,
    slug                text NOT NULL UNIQUE,
    ciudad              text NOT NULL,
    direccion           text,
    whatsapp            text CHECK (whatsapp ~ '^\+[1-9][0-9]{6,14}$'),
    email               text,
    visibilidad_precios visibilidad_precios NOT NULL DEFAULT 'oculto',
    es_principal        boolean NOT NULL DEFAULT false,
    activa              boolean NOT NULL DEFAULT true,
    creado_en           timestamptz NOT NULL DEFAULT now(),
    actualizado_en      timestamptz NOT NULL DEFAULT now(),
    -- Destino de las llaves foráneas compuestas.
    UNIQUE (id, proveedor_id),
    -- La principal no se desactiva.
    CONSTRAINT sucursales_principal_activa CHECK (NOT es_principal OR activa)
);

-- Una sola principal por cuenta.
CREATE UNIQUE INDEX sucursales_principal_idx ON sucursales (proveedor_id) WHERE es_principal;

INSERT INTO sucursales (proveedor_id, nombre, slug, ciudad, direccion, whatsapp, email, visibilidad_precios, es_principal, creado_en)
SELECT id, nombre, slug, ciudad, direccion, whatsapp, email, visibilidad_precios, true, creado_en
FROM proveedores;

-- Perfiles de permisos que el dueño asigna a su equipo. La lista de permisos
-- asignables también se valida en Go (auth.PermisosAsignables); cada fase que
-- agregue módulos amplía este CHECK con una migración nueva.
CREATE TABLE perfiles_permiso (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id   bigint NOT NULL REFERENCES proveedores (id),
    nombre         text NOT NULL,
    permisos       text[] NOT NULL DEFAULT '{}',
    creado_en      timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now(),
    UNIQUE (proveedor_id, nombre),
    UNIQUE (id, proveedor_id),
    CONSTRAINT perfiles_permiso_asignables CHECK (permisos <@ ARRAY[
        'pedidos:ver', 'pedidos:gestionar',
        'productos:ver', 'productos:editar',
        'stock:ver', 'stock:ajustar',
        'clientes:ver', 'clientes:administrar',
        'bonos:ver', 'bonos:administrar'
    ]::text[])
);

-- Perfiles de partida para las cuentas existentes (editables).
INSERT INTO perfiles_permiso (proveedor_id, nombre, permisos)
SELECT p.id, v.nombre, v.permisos
FROM proveedores p
CROSS JOIN (VALUES
    ('Despachador', ARRAY['pedidos:ver', 'pedidos:gestionar', 'stock:ver']),
    ('Cartera',     ARRAY['clientes:ver', 'pedidos:ver']),
    ('Cajero',      ARRAY['productos:ver', 'stock:ver']),
    ('Contador',    ARRAY['pedidos:ver', 'clientes:ver', 'stock:ver', 'bonos:ver'])
) AS v (nombre, permisos);

-- Perfil del miembro del equipo (rol operador_pedidos). NULL = permisos fijos del rol.
ALTER TABLE usuarios ADD COLUMN perfil_id bigint REFERENCES perfiles_permiso (id);

-- Sucursales a las que tiene acceso un usuario. Sin filas = todas las de su cuenta.
CREATE TABLE usuario_sucursales (
    usuario_id  bigint NOT NULL REFERENCES usuarios (id),
    sucursal_id bigint NOT NULL REFERENCES sucursales (id),
    PRIMARY KEY (usuario_id, sucursal_id)
);

-- ---------------------------------------------------------------------------
-- sucursal_id en lo que divide la sucursal. Se llena con la principal.
-- ---------------------------------------------------------------------------

ALTER TABLE productos ADD COLUMN sucursal_id bigint;
ALTER TABLE pedidos_proveedor ADD COLUMN sucursal_id bigint;
ALTER TABLE proveedor_clientes ADD COLUMN sucursal_id bigint;
ALTER TABLE reglas_bono ADD COLUMN sucursal_id bigint;
ALTER TABLE bonos ADD COLUMN sucursal_id bigint;
ALTER TABLE movimientos_billetera ADD COLUMN sucursal_id bigint;

UPDATE productos t SET sucursal_id = s.id FROM sucursales s WHERE s.proveedor_id = t.proveedor_id AND s.es_principal;
UPDATE pedidos_proveedor t SET sucursal_id = s.id FROM sucursales s WHERE s.proveedor_id = t.proveedor_id AND s.es_principal;
UPDATE proveedor_clientes t SET sucursal_id = s.id FROM sucursales s WHERE s.proveedor_id = t.proveedor_id AND s.es_principal;
UPDATE reglas_bono t SET sucursal_id = s.id FROM sucursales s WHERE s.proveedor_id = t.proveedor_id AND s.es_principal;
UPDATE bonos t SET sucursal_id = s.id FROM sucursales s WHERE s.proveedor_id = t.proveedor_id AND s.es_principal;

-- movimientos_billetera es de solo inserción (trigger). Se apaga solo para este llenado.
ALTER TABLE movimientos_billetera DISABLE TRIGGER movimientos_billetera_sin_cambios;
UPDATE movimientos_billetera t SET sucursal_id = s.id FROM sucursales s WHERE s.proveedor_id = t.proveedor_id AND s.es_principal;
ALTER TABLE movimientos_billetera ENABLE TRIGGER movimientos_billetera_sin_cambios;

ALTER TABLE productos
    ALTER COLUMN sucursal_id SET NOT NULL,
    ADD CONSTRAINT productos_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    DROP CONSTRAINT productos_proveedor_id_sku_key,
    DROP CONSTRAINT productos_proveedor_id_slug_key,
    ADD CONSTRAINT productos_sucursal_sku_key UNIQUE (sucursal_id, sku),
    ADD CONSTRAINT productos_sucursal_slug_key UNIQUE (sucursal_id, slug);

ALTER TABLE pedidos_proveedor
    ALTER COLUMN sucursal_id SET NOT NULL,
    ADD CONSTRAINT pedidos_proveedor_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    DROP CONSTRAINT pedidos_proveedor_pedido_id_proveedor_id_key,
    ADD CONSTRAINT pedidos_proveedor_pedido_sucursal_key UNIQUE (pedido_id, sucursal_id);

ALTER TABLE proveedor_clientes
    ALTER COLUMN sucursal_id SET NOT NULL,
    ADD CONSTRAINT proveedor_clientes_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id),
    DROP CONSTRAINT proveedor_clientes_pkey,
    ADD PRIMARY KEY (sucursal_id, cliente_id);

ALTER TABLE reglas_bono
    ALTER COLUMN sucursal_id SET NOT NULL,
    ADD CONSTRAINT reglas_bono_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id);

ALTER TABLE bonos
    ALTER COLUMN sucursal_id SET NOT NULL,
    ADD CONSTRAINT bonos_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id);

ALTER TABLE movimientos_billetera
    ALTER COLUMN sucursal_id SET NOT NULL,
    ADD CONSTRAINT movimientos_billetera_sucursal_fk FOREIGN KEY (sucursal_id, proveedor_id) REFERENCES sucursales (id, proveedor_id);

CREATE INDEX productos_sucursal_idx ON productos (sucursal_id, activo);
CREATE INDEX pedidos_proveedor_sucursal_idx ON pedidos_proveedor (sucursal_id, estado, creado_en DESC);
CREATE INDEX proveedor_clientes_proveedor_idx ON proveedor_clientes (proveedor_id, cliente_id);
CREATE INDEX reglas_bono_sucursal_idx ON reglas_bono (sucursal_id, activa);
CREATE INDEX bonos_billetera_sucursal_idx ON bonos (sucursal_id, cliente_id, vence_en NULLS LAST) WHERE monto_disponible > 0;
CREATE INDEX movimientos_billetera_sucursal_idx ON movimientos_billetera (sucursal_id, cliente_id, creado_en DESC);

-- +goose Down
-- Solo es seguro mientras ninguna cuenta tenga una segunda sucursal: al volver
-- a las llaves por proveedor, dos sucursales con el mismo SKU o el mismo
-- cliente chocarían.

DROP INDEX movimientos_billetera_sucursal_idx;
DROP INDEX bonos_billetera_sucursal_idx;
DROP INDEX reglas_bono_sucursal_idx;
DROP INDEX proveedor_clientes_proveedor_idx;
DROP INDEX pedidos_proveedor_sucursal_idx;
DROP INDEX productos_sucursal_idx;

ALTER TABLE movimientos_billetera DROP CONSTRAINT movimientos_billetera_sucursal_fk, DROP COLUMN sucursal_id;
ALTER TABLE bonos DROP CONSTRAINT bonos_sucursal_fk, DROP COLUMN sucursal_id;
ALTER TABLE reglas_bono DROP CONSTRAINT reglas_bono_sucursal_fk, DROP COLUMN sucursal_id;

ALTER TABLE proveedor_clientes
    DROP CONSTRAINT proveedor_clientes_pkey,
    ADD PRIMARY KEY (proveedor_id, cliente_id),
    DROP CONSTRAINT proveedor_clientes_sucursal_fk,
    DROP COLUMN sucursal_id;

ALTER TABLE pedidos_proveedor
    DROP CONSTRAINT pedidos_proveedor_pedido_sucursal_key,
    ADD CONSTRAINT pedidos_proveedor_pedido_id_proveedor_id_key UNIQUE (pedido_id, proveedor_id),
    DROP CONSTRAINT pedidos_proveedor_sucursal_fk,
    DROP COLUMN sucursal_id;

ALTER TABLE productos
    DROP CONSTRAINT productos_sucursal_sku_key,
    DROP CONSTRAINT productos_sucursal_slug_key,
    ADD CONSTRAINT productos_proveedor_id_sku_key UNIQUE (proveedor_id, sku),
    ADD CONSTRAINT productos_proveedor_id_slug_key UNIQUE (proveedor_id, slug),
    DROP CONSTRAINT productos_sucursal_fk,
    DROP COLUMN sucursal_id;

DROP TABLE usuario_sucursales;
ALTER TABLE usuarios DROP COLUMN perfil_id;
DROP TABLE perfiles_permiso;
DROP TABLE sucursales;
