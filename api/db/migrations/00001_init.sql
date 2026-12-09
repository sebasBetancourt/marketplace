-- Esquema inicial del marketplace B2B ferretero.
-- Montos en COP como bigint (sin decimales). Fechas en timestamptz.
-- Teléfonos siempre en E.164, con el código de país: +573001234567.
-- Las decisiones y preguntas abiertas están en docs/scope.md.

-- +goose Up

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TYPE rol_usuario AS ENUM (
    'superadmin',        -- gestiona toda la plataforma
    'proveedor',         -- administra los productos y pedidos de su distribuidora
    'operador_pedidos',  -- gestiona pedidos; puede estar ligado a una distribuidora o no
    'cliente'            -- ferretería que compra al por mayor
);

CREATE TYPE estado_proveedor AS ENUM ('pendiente', 'verificado', 'suspendido');
CREATE TYPE estado_cliente AS ENUM ('pendiente', 'activo', 'suspendido');

-- Quién ve el precio de los productos de un proveedor.
CREATE TYPE visibilidad_precios AS ENUM (
    'publico',      -- cualquiera
    'registrados',  -- solo clientes con sesión
    'oculto'        -- nadie: se negocia directamente
);

CREATE TYPE estado_pedido AS ENUM (
    'pendiente',       -- recién creado por el cliente
    'en_negociacion',  -- cliente y proveedor definen precio y detalles
    'confirmado',      -- el proveedor confirmó manualmente que la compra va
    'entregado',
    'cancelado',       -- lo canceló el cliente
    'rechazado',       -- lo rechazó el proveedor
    'fallido'          -- error técnico del sistema
);

CREATE TYPE motivo_movimiento_stock AS ENUM ('ingreso', 'salida_pedido', 'ajuste');

-- ---------------------------------------------------------------------------
-- Actores
-- ---------------------------------------------------------------------------

CREATE TABLE proveedores (
    id                           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre                       text NOT NULL,
    slug                         text NOT NULL UNIQUE,
    nit                          text UNIQUE,
    ciudad                       text NOT NULL,
    direccion                    text,
    whatsapp                     text CHECK (whatsapp ~ '^\+[1-9][0-9]{6,14}$'),
    email                        text,
    estado                       estado_proveedor NOT NULL DEFAULT 'pendiente',
    visibilidad_precios          visibilidad_precios NOT NULL DEFAULT 'oculto',
    creado_en                    timestamptz NOT NULL DEFAULT now(),
    actualizado_en               timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE clientes (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    razon_social    text NOT NULL,
    nit             text UNIQUE,
    ciudad          text NOT NULL,
    direccion       text NOT NULL,
    telefono        text NOT NULL CHECK (telefono ~ '^\+[1-9][0-9]{6,14}$'),
    email           text,
    estado          estado_cliente NOT NULL DEFAULT 'activo',
    -- Ley 1581: cuándo aceptó el tratamiento de datos. NULL = aún no acepta.
    acepta_datos_en timestamptz,
    creado_en       timestamptz NOT NULL DEFAULT now(),
    actualizado_en  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usuarios (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre           text NOT NULL,
    -- Se puede iniciar sesión con email o con celular; al menos uno es obligatorio.
    email            text,
    telefono         text CHECK (telefono ~ '^\+[1-9][0-9]{6,14}$'),
    password_hash    text NOT NULL,
    rol              rol_usuario NOT NULL,
    proveedor_id     bigint REFERENCES proveedores (id),
    cliente_id       bigint REFERENCES clientes (id),
    activo           boolean NOT NULL DEFAULT true,
    ultimo_acceso_en timestamptz,
    creado_en        timestamptz NOT NULL DEFAULT now(),
    actualizado_en   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT usuarios_identificador CHECK (email IS NOT NULL OR telefono IS NOT NULL),
    -- Cada rol pertenece a lo que le corresponde. Un operador_pedidos sin
    -- proveedor ve los pedidos de todas las distribuidoras.
    CONSTRAINT usuarios_pertenencia CHECK (
        (rol = 'superadmin'       AND proveedor_id IS NULL     AND cliente_id IS NULL) OR
        (rol = 'proveedor'        AND proveedor_id IS NOT NULL AND cliente_id IS NULL) OR
        (rol = 'operador_pedidos' AND cliente_id IS NULL) OR
        (rol = 'cliente'          AND cliente_id IS NOT NULL   AND proveedor_id IS NULL)
    )
);

CREATE UNIQUE INDEX usuarios_email_key ON usuarios (lower(email));
CREATE UNIQUE INDEX usuarios_telefono_key ON usuarios (telefono);
CREATE INDEX usuarios_proveedor_idx ON usuarios (proveedor_id) WHERE proveedor_id IS NOT NULL;
CREATE INDEX usuarios_cliente_idx ON usuarios (cliente_id) WHERE cliente_id IS NOT NULL;

CREATE TABLE sesiones (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario_id bigint NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE,  -- nunca se guarda el token en claro
    ip         inet,
    user_agent text,
    creado_en  timestamptz NOT NULL DEFAULT now(),
    expira_en  timestamptz NOT NULL
);

CREATE INDEX sesiones_usuario_idx ON sesiones (usuario_id);

-- ---------------------------------------------------------------------------
-- Catálogo
-- ---------------------------------------------------------------------------

-- Categorías globales de la plataforma (no por proveedor) para poder comparar.
CREATE TABLE categorias (
    id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre   text NOT NULL,
    slug     text NOT NULL UNIQUE,
    padre_id bigint REFERENCES categorias (id),
    orden    integer NOT NULL DEFAULT 0,
    activa   boolean NOT NULL DEFAULT true
);

CREATE INDEX categorias_padre_idx ON categorias (padre_id);

-- Los productos no se borran: se desactivan, porque los pedidos los referencian.
CREATE TABLE productos (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id    bigint NOT NULL REFERENCES proveedores (id),
    categoria_id    bigint REFERENCES categorias (id),
    sku             text NOT NULL,
    nombre          text NOT NULL,
    slug            text NOT NULL,
    descripcion     text,
    marca           text,
    unidad_venta    text NOT NULL DEFAULT 'unidad',  -- unidad, caja, paquete, metro...
    -- Precio estándar que pone el proveedor. Se ajusta por cliente en la negociación.
    precio          bigint CHECK (precio >= 0),
    -- IVA que se le suma al precio. 0 = el producto se vende sin IVA.
    iva_pct         smallint NOT NULL DEFAULT 0 CHECK (iva_pct IN (0, 5, 19)),
    -- Stock real; solo lo ven el proveedor y el superadmin, nunca el cliente.
    -- Se mueve manualmente y cada cambio queda en movimientos_stock.
    stock           integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
    activo          boolean NOT NULL DEFAULT true,
    creado_en       timestamptz NOT NULL DEFAULT now(),
    actualizado_en  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (proveedor_id, sku),
    UNIQUE (proveedor_id, slug)
);

CREATE INDEX productos_categoria_idx ON productos (categoria_id);
CREATE INDEX productos_nombre_trgm_idx ON productos USING gin (nombre gin_trgm_ops);

CREATE TABLE producto_imagenes (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id bigint NOT NULL REFERENCES productos (id) ON DELETE CASCADE,
    url         text NOT NULL,
    orden       integer NOT NULL DEFAULT 0,
    creado_en   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX producto_imagenes_producto_idx ON producto_imagenes (producto_id, orden);

-- ---------------------------------------------------------------------------
-- Carrito (solo clientes registrados; los anónimos usan localStorage)
-- ---------------------------------------------------------------------------

CREATE TABLE carrito_items (
    cliente_id  bigint NOT NULL REFERENCES clientes (id) ON DELETE CASCADE,
    producto_id bigint NOT NULL REFERENCES productos (id),
    cantidad    integer NOT NULL CHECK (cantidad > 0),
    agregado_en timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (cliente_id, producto_id)
);

-- ---------------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------------

-- Lo que el cliente envía desde su carrito. Puede incluir varios proveedores.
CREATE TABLE pedidos (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cliente_id        bigint NOT NULL REFERENCES clientes (id),
    usuario_id        bigint NOT NULL REFERENCES usuarios (id),
    direccion_entrega text NOT NULL,  -- copia al momento del pedido
    notas             text,
    creado_en         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX pedidos_cliente_idx ON pedidos (cliente_id, creado_en DESC);

-- La parte del pedido que le toca a cada proveedor. Aquí vive el estado.
CREATE TABLE pedidos_proveedor (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id      bigint NOT NULL REFERENCES pedidos (id),
    proveedor_id   bigint NOT NULL REFERENCES proveedores (id),
    estado         estado_pedido NOT NULL DEFAULT 'pendiente',
    operador_id    bigint REFERENCES usuarios (id),  -- quién lo está gestionando
    motivo_estado  text,  -- razón de cancelado, rechazado o fallido
    creado_en      timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now(),
    UNIQUE (pedido_id, proveedor_id)
);

CREATE INDEX pedidos_proveedor_bandeja_idx ON pedidos_proveedor (proveedor_id, estado, creado_en DESC);

-- Copia los datos del producto: si el producto cambia, el pedido no.
CREATE TABLE detalle_pedido (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_proveedor_id bigint NOT NULL REFERENCES pedidos_proveedor (id),
    producto_id         bigint NOT NULL REFERENCES productos (id),
    sku                 text NOT NULL,
    nombre              text NOT NULL,
    unidad_venta        text NOT NULL,
    cantidad            integer NOT NULL CHECK (cantidad > 0),
    precio_estandar     bigint CHECK (precio_estandar >= 0),  -- NULL si el proveedor no tenía precio
    precio_acordado     bigint CHECK (precio_acordado >= 0),  -- se llena en la negociación
    iva_pct             smallint NOT NULL CHECK (iva_pct IN (0, 5, 19)),
    UNIQUE (pedido_proveedor_id, producto_id)
);

CREATE INDEX detalle_pedido_producto_idx ON detalle_pedido (producto_id);

-- Historial de cambios de estado: auditoría y métricas de tiempo de respuesta.
CREATE TABLE pedido_eventos (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_proveedor_id bigint NOT NULL REFERENCES pedidos_proveedor (id),
    estado_anterior     estado_pedido,
    estado_nuevo        estado_pedido NOT NULL,
    usuario_id          bigint REFERENCES usuarios (id),  -- NULL = lo hizo el sistema
    nota                text,
    creado_en           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX pedido_eventos_pedido_idx ON pedido_eventos (pedido_proveedor_id, creado_en);

-- ---------------------------------------------------------------------------
-- Stock
-- ---------------------------------------------------------------------------

-- Cada cambio manual de stock queda registrado. Si sale por un pedido, se liga
-- a ese subpedido. productos.stock se actualiza en la misma transacción.
CREATE TABLE movimientos_stock (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id         bigint NOT NULL REFERENCES productos (id),
    cantidad            integer NOT NULL CHECK (cantidad <> 0),  -- + entra, - sale
    motivo              motivo_movimiento_stock NOT NULL,
    pedido_proveedor_id bigint REFERENCES pedidos_proveedor (id),
    usuario_id          bigint NOT NULL REFERENCES usuarios (id),
    nota                text,
    creado_en           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT movimientos_stock_salida_con_pedido CHECK (
        motivo <> 'salida_pedido' OR pedido_proveedor_id IS NOT NULL
    )
);

CREATE INDEX movimientos_stock_producto_idx ON movimientos_stock (producto_id, creado_en DESC);
CREATE INDEX movimientos_stock_pedido_idx ON movimientos_stock (pedido_proveedor_id)
    WHERE pedido_proveedor_id IS NOT NULL;

-- +goose Down

DROP TABLE movimientos_stock;
DROP TABLE pedido_eventos;
DROP TABLE detalle_pedido;
DROP TABLE pedidos_proveedor;
DROP TABLE pedidos;
DROP TABLE carrito_items;
DROP TABLE producto_imagenes;
DROP TABLE productos;
DROP TABLE categorias;
DROP TABLE sesiones;
DROP TABLE usuarios;
DROP TABLE clientes;
DROP TABLE proveedores;

DROP TYPE motivo_movimiento_stock;
DROP TYPE estado_pedido;
DROP TYPE visibilidad_precios;
DROP TYPE estado_cliente;
DROP TYPE estado_proveedor;
DROP TYPE rol_usuario;
