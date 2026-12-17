# Plan de implementación — Fase 2: datos fiscales y condiciones de crédito del cliente

Fase 2 de [`contabilidad.md`](contabilidad.md). **Borrador del 16 de diciembre de 2026, para revisión** del
desarrollador antes de escribir código.

## Qué entrega esta fase

1. **Datos fiscales del cliente**, completos para facturar con Factus en la fase 6:
   - tipo de persona y tipo de documento;
   - número con **dígito de verificación** calculado;
   - razón social o nombre, y nombre comercial;
   - responsabilidades fiscales y tributo;
   - **municipio con código DANE**;
   - **correo de facturación**;
   - **ubicación** para el enlace de Google Maps de la guía.
2. **Condiciones comerciales por sucursal**: forma de pago habitual (contado o crédito), **plazo** en días, **cupo** y
   **bloqueo manual** para pedidos nuevos.
3. **Importación de clientes** por CSV (la migración desde Siscontri), con vista previa, en la sucursal elegida.
4. El bloqueo **se aplica**: una ferretería bloqueada en una sucursal no puede enviarle pedidos.

Lo que **no** entra: la cartera, los saldos y el uso del cupo (fase 3), la decisión de contado o crédito en cada
pedido (fase 3, al confirmar o facturar), los intereses y la factura.

## Qué pide Factus del cliente (verificado en su documentación)

| Campo de Factus | Cómo lo guardamos |
|---|---|
| `identification_document_code` | `tipo_documento`: 13 cédula, 31 NIT, 22 cédula de extranjería, 41 pasaporte, 42 documento extranjero, 47 PEP, 48 PPT. |
| `identification` (sin DV) | `nit` (la columna que ya existe; guarda el número de documento, sea NIT o cédula). |
| `dv` | `dv`, calculado con el algoritmo de la DIAN (módulo 11). Solo para NIT. |
| `legal_organization_code` | `tipo_persona`: 1 jurídica, 2 natural. |
| `company` / `names` | `razon_social` (ya existe): la razón social de la jurídica o el nombre completo de la natural. |
| `trade_name` | `nombre_comercial` (nuevo, opcional). |
| `tribute_code` | `tributo`: `01` (IVA) o `ZZ` (no aplica). |
| `responsibilities` | `responsabilidades`: O-13 gran contribuyente, O-15 autorretenedor, O-23 agente de retención de IVA, O-47 régimen simple, R-99-PN no aplica. |
| `municipality_code` | `municipio_codigo` (DANE, 5 dígitos; Pasto = 52001). Verificar con Factus en la fase 6 que el código que esperan es el DANE. |
| `address`, `phone`, `email` | `direccion` y `telefono` (ya existen) y `email_facturacion` (nuevo; si falta, se usa `email`). |

## Decisiones de diseño (para aprobar)

| # | Decisión | Por qué |
|---|---|---|
| D1 | Los datos fiscales son **de la ferretería** y se comparten entre todas las cuentas, como hoy `clientes`. | Una ferretería tiene un solo NIT y una sola razón social, le compre a quien le compre. |
| D2 | **Quién edita los datos fiscales**: la propia ferretería (tienda → *Mi ferretería*), cualquier cuenta que la tenga como cliente con `clientes:administrar` y el superadmin. Todo cambio queda en la auditoría con el antes y el después. | Hoy solo el superadmin edita; para facturar, la distribuidora necesita completarlos sin esperar a nadie. |
| D3 | Las **condiciones comerciales** viven en `proveedor_clientes` (ya es por sucursal). | Plazo, cupo y bloqueo son de la relación sucursal–cliente, no de la ferretería. |
| D4 | Las condiciones las edita quien tiene `clientes:administrar` en esa sucursal. En la fase 3 pasan al módulo **Cartera**. | No se crea un permiso que en la fase siguiente cambia. |
| D5 | El **bloqueo** impide **enviar** pedidos a esa sucursal; la ferretería sigue viendo precios y armando el carrito. | Es la propuesta de `contabilidad.md` ("por confirmar"); evita que pierda lo que ya eligió. |
| D6 | La **ubicación** se toma sin mapa incrustado: en la tienda, "Usar mi ubicación actual" (GPS del celular, estando en la ferretería); en el panel, pegando un enlace de Google Maps o las coordenadas. | No hay que agregar un proveedor de mapas ni tocar la CSP. El enlace de la guía se arma con las coordenadas. |
| D7 | **Municipios**: tabla `municipios` con la DIVIPOLA del DANE (unos 1.120), cargada en una migración de solo datos. | Búsqueda rápida y código validado por la base de datos. |
| D8 | El número de documento sigue siendo único, pero por **tipo y número** (`UNIQUE (tipo_documento, nit)`), no solo por número. | Una cédula y un NIT pueden coincidir en número. |
| D9 | Datos fiscales **completos** = los que pide Factus para facturar. Se calcula en Go y se muestra como "Faltan datos para facturar: …"; **no bloquea pedidos**. | Bloquear pedidos por datos fiscales frenaría el piloto; se exigen al facturar (fase 6). |
| D10 | Las ferreterías importadas (o registradas a mano sin cuenta) entran a la tienda con un **enlace de invitación** de un solo uso que la distribuidora les manda por WhatsApp. El registro normal **no** se vincula a una ferretería existente por teléfono o NIT. | Hoy el registro siempre crea una ferretería nueva: con la importación quedarían duplicados. Vincular por teléfono o NIT dejaría que cualquiera que conozca esos datos se quede con la ficha, los pedidos y la billetera de otra ferretería. |

## 1. Base de datos

### `00010_clientes_fiscal.sql`

```
municipios
  codigo char(5) PRIMARY KEY (DANE), nombre, departamento, departamento_codigo char(2)
  índice trigram sobre nombre (búsqueda "pasto", "ipiales")

clientes (columnas nuevas, todas opcionales para no romper a los existentes)
  tipo_persona        text CHECK IN ('juridica','natural')
  tipo_documento      text CHECK IN ('13','22','31','41','42','47','48')
  dv                  smallint CHECK (dv BETWEEN 0 AND 9)
  nombre_comercial    text
  responsabilidades   text[] NOT NULL DEFAULT '{R-99-PN}' CHECK (<@ lista de códigos)
  tributo             text NOT NULL DEFAULT 'ZZ' CHECK IN ('01','ZZ')
  municipio_codigo    char(5) REFERENCES municipios
  email_facturacion   text
  latitud, longitud   numeric(9,6) con CHECK de rango (y las dos o ninguna)
  fiscal_actualizado_en, fiscal_actualizado_por

  UNIQUE (nit) pasa a UNIQUE (tipo_documento, nit)
  CHECK: dv solo si tipo_documento = '31'

proveedor_clientes (condiciones por sucursal)
  forma_pago      text NOT NULL DEFAULT 'contado' CHECK IN ('contado','credito')
  plazo_dias      integer CHECK (1..365), obligatorio si es a crédito
  cupo            bigint CHECK (>= 0); NULL = sin cupo
  bloqueado_en    timestamptz, bloqueado_por bigint, motivo_bloqueo text
  CHECK: bloqueado_en y motivo_bloqueo van juntos

sucursales
  plazo_credito_defecto integer NOT NULL DEFAULT 30 CHECK (1..365)
```

- Los clientes existentes quedan con `tipo_documento = '31'` si tienen `nit`, y sin tipo si no. El DV **no** se
  rellena en la migración: se calcula al guardar (así cada NIT existente se revisa una vez).
- `Down`: revierte columnas, restricciones y la tabla.

### `00011_municipios.sql` (solo datos)

- `INSERT` de la DIVIPOLA vigente del DANE, generados con un script (`api/cmd/divipola`) a partir del CSV oficial. El
  script queda en el repo para regenerar cuando el DANE actualice.

## 2. Validaciones (Go)

- **`platform/documento`**:
  - `DigitoVerificacion(nit string) int`, con el algoritmo de la DIAN (pesos 3, 7, 13, 17, 19, 23, 29, 37, 41, 43,
    47, 53, 59, 67, 71 y módulo 11).
  - `Normalizar(numero)`: quita puntos, espacios y un DV pegado (`900123456-7`).
  - **Pruebas** con NIT reales públicos (DIAN, entidades del Estado) y casos borde.
- Si el usuario escribe el DV y no coincide con el calculado: **error claro** ("El dígito de verificación de
  900123456 es 8"), no se corrige en silencio.
- Natural con NIT (persona natural responsable de IVA): permitido.
- `responsabilidades`: solo códigos de la lista; `R-99-PN` no se combina con otras.
- Coordenadas: rango de Colombia con margen (latitud −5 a 14, longitud −82 a −66), para atrapar coordenadas
  invertidas.
- Enlace de Google Maps → coordenadas: se aceptan los formatos `@lat,lng`, `?q=lat,lng` y `lat, lng`. Los enlaces
  cortos (`maps.app.goo.gl`) **no** se resuelven desde la API, porque sería una petición a un dominio externo con datos
  del usuario; se pide pegar el enlace largo o las coordenadas.

## 3. API

### Municipios (público)

| Ruta | Qué hace |
|---|---|
| `GET /municipios?q=pasto` | Hasta 20 resultados por nombre o código, con su departamento. Cacheable. |

### Panel (`internal/clientes`)

| Ruta | Permiso | Qué hace |
|---|---|---|
| `GET /clientes/{id}` | `clientes:ver` | Gana `fiscal` (todos los datos, más `faltantes` y `completo`) y `condiciones` por sucursal visible. |
| `PUT /clientes/{id}/fiscal` | `clientes:administrar` | Edita los datos fiscales (D2). Calcula el DV, valida y audita el antes y el después. |
| `PUT /clientes/{id}/condiciones` | `clientes:administrar` | `{sucursal_id, forma_pago, plazo_dias, cupo}`. Sin `plazo_dias` a crédito, usa el plazo por defecto de la sucursal. |
| `POST /clientes/{id}/bloqueo` | `clientes:administrar` | `{sucursal_id, bloqueado, motivo}`. El motivo es obligatorio al bloquear. Se audita. |
| `GET /clientes?...` | `clientes:ver` | Nuevos filtros `credito=true`, `bloqueado=true` y `fiscal=incompleto`, y nuevas columnas `forma_pago`, `plazo_dias` y `bloqueado` (de la sucursal elegida, o la más restrictiva si está en "Todas"). |
| `POST /clientes/importar?aplicar=` | `clientes:administrar` | CSV a una sucursal (sección 5). |

`PUT /clientes/{id}` (datos básicos, hoy solo superadmin) queda igual. Los campos de contacto pasan a editarse
también en `/fiscal`.

### Tienda (ferretería con sesión)

| Ruta | Qué hace |
|---|---|
| `GET /ferreteria` | Sus datos (básicos y fiscales) y, por cada sucursal con la que compra, si está **bloqueada**, con el motivo y el WhatsApp de la sucursal. |
| `PUT /ferreteria/fiscal` | La ferretería completa o corrige sus datos de facturación (mismas validaciones). |
| `PUT /ferreteria/ubicacion` | `{latitud, longitud}` desde el GPS del celular. |

### Pedidos

- `pedidos.Crear`: si el cliente está **bloqueado** en la sucursal de algún subpedido, responde **422
  `cliente_bloqueado`** con las sucursales (nombre, motivo y WhatsApp) y el mensaje "Comunícate con {sucursal} para
  enviar pedidos". Se revisa dentro de la misma transacción.
- `GET /carrito` agrega `bloqueos` (sucursal por su slug, motivo y WhatsApp), para que la tienda marque esos grupos
  antes de llegar a enviar.

### Sucursales

- `DatosSucursal` gana `plazo_credito_defecto`.

### Auditoría

Nuevas acciones: `cliente_fiscal_editado` (con antes y después), `cliente_condiciones`, `cliente_bloqueado`,
`cliente_desbloqueado` y `clientes_importados`.

### OpenAPI

Esquemas `Municipio`, `DatosFiscales` (con `faltantes`), `CondicionesCliente` y `FilaImportacionClientes`; error
`cliente_bloqueado`. `pnpm gen:api` en los dos frontends.

## 4. Pantallas

### Panel

- **Ficha del cliente**:
  - Tarjeta **Datos de facturación**:
    - tipo de persona, tipo de documento, número con DV calculado al escribir, razón social o nombre y nombre
      comercial;
    - responsabilidades (casillas con explicación) y tributo;
    - municipio (buscador), dirección, teléfono y correo de facturación;
    - ubicación: pegar el enlace o las coordenadas, y un botón "Ver en Google Maps" para comprobarla.
    - Arriba, si faltan datos: "Faltan datos para facturar: municipio, correo de facturación".
  - Tarjeta **Condiciones con {sucursal}**, una por sucursal visible (o la del selector):
    - contado o crédito;
    - plazo, con los atajos 15, 30 y 90 días y un campo libre;
    - cupo, con "Sin cupo" como opción.
  - Tarjeta **Bloqueo**: bloquear o desbloquear para pedidos nuevos, con motivo obligatorio y el aviso "La ferretería
    verá este motivo". Se ve quién bloqueó y cuándo.
- **Lista de clientes**: insignias "A crédito · 30 días", "Bloqueado" y "Faltan datos", y pestañas o filtros para cada
  caso.
- **Importar clientes** (`/clientes/importar`, mismo diseño que importar productos):
  - sucursal de destino;
  - plantilla descargable;
  - casilla obligatoria "Las ferreterías autorizaron el registro de sus datos" (Ley 1581);
  - **vista previa** fila por fila (crea, vincula, actualiza o error) y botón **Aplicar**.
- **Sucursales**: campo "Plazo de crédito por defecto".

### Tienda

- **Mi ferretería** (`/mi-ferreteria`, en el menú de la cuenta):
  - datos de facturación;
  - "Usar mi ubicación actual", que pide el permiso del navegador y explica para qué ("para que el repartidor llegue
    directo");
  - el estado con cada proveedor.
- **Carrito y Enviar pedido**: si una sucursal tiene bloqueada a la ferretería, su grupo muestra el motivo y "Para pedirle
  a {sucursal}, comunícate con ellos" con el WhatsApp, y no deja enviar hasta quitar esos productos.

## 5. Importación de clientes (Siscontri)

- **CSV**, máximo 2 MB y 2.000 filas. Reutiliza `platform/csvx`.
- **Columnas**: `tipo_documento`, `numero`, `dv` (opcional), `tipo_persona`, `razon_social`, `nombre_comercial`,
  `responsabilidades` (separadas por `;`), `municipio` (código DANE o nombre, que se resuelve por la tabla),
  `direccion`, `telefono`, `email`, `email_facturacion`, `forma_pago`, `plazo_dias` y `cupo`.
- **Por fila**:
  - Se busca la ferretería por **tipo y número de documento**; si no aparece, por **teléfono**.
  - Si existe: se completan los datos fiscales vacíos (no se pisan los ya llenos) y se **vincula** a la sucursal.
  - Si no existe: se **crea** y se vincula.
  - Las condiciones se fijan en la sucursal de destino.
- **No** se crean cuentas de la tienda en la importación. Cada ferretería entra con su **enlace de invitación** (D10).
- La **vista previa no escribe nada**. **Aplicar** va en una transacción: todo o nada.
- Mapeo de Siscontri: se ajusta cuando tengamos un archivo de muestra exportado (ver preguntas). La cartera
  pendiente de Siscontri se importa en la **fase 3**.

## 5b. Invitaciones a la tienda (D10)

- **Tabla** `invitaciones_cliente`: cliente, cuenta que invita, token (se guarda solo su hash, como las sesiones),
  vence en 7 días, usada_en.
- **Panel**: en la ficha de una ferretería **sin cuenta**, botón **Invitar a la tienda**.
  - Genera el enlace (`/registro?invitacion=…`).
  - Abre WhatsApp con un mensaje listo al teléfono del negocio.
  - Se puede copiar.
  - Generar uno nuevo invalida el anterior.
- **Tienda**: con el enlace, el registro muestra la ferretería ("Vas a crear la cuenta de Ferretería X") y solo pide
  los datos de la persona (nombre, celular o correo, contraseña) y la aceptación del tratamiento de datos. Al terminar,
  la cuenta queda ligada a **esa** ferretería, se registra `acepta_datos_en` y el enlace se marca como usado.
- **Límites**: el enlace sirve una vez. Si la ferretería ya tiene cuenta, no se puede invitar. Los intentos con un
  enlace vencido o inválido cuentan en el límite de peticiones del registro.
- **Ley 1581**: hasta que la ferretería acepte, sus datos solo los usa la distribuidora que la registró, como hoy en
  el alta manual.

## 6. Orden de trabajo

Cada paso deja el sistema funcionando y se puede subir por separado.

1. ✅ **Base de datos**: `00010` (columnas, restricciones, condiciones por sucursal e `invitaciones_cliente`), `00011`
   (1.122 municipios de la DIVIPOLA, generados con `cmd/divipola` desde
   `https://www.datos.gov.co/resource/gdxc-w37w.csv?$limit=5000`; el enlace viejo `api/views/.../rows.csv` ya no
   funciona) y sqlc.
2. ✅ **Validaciones**: `platform/documento` con pruebas unitarias. Incluye el DV de la DIAN (probado con seis NIT
   públicos), normalizar el número (puntos, espacios, DV pegado con guion y ceros a la izquierda), las
   responsabilidades, la ubicación y la lectura de enlaces de Google Maps (`@lat,lng`, `!3d…!4d…`, `q`, `query`,
   `ll`); los enlaces cortos se rechazan con instrucciones.
3. ✅ **API del panel**: fiscal, condiciones, bloqueo, filtros de la lista, municipios y `plazo_credito_defecto` en
   Sucursales. OpenAPI y tipos de los dos frontends. Decisiones al implementar:
   - con municipio, la `ciudad` del cliente pasa a ser el nombre del municipio (es la que se ve en listas y pedidos);
   - una persona jurídica solo se guarda con NIT;
   - "Última edición por" muestra la cuenta (o "La ferretería"), no la persona: los datos se comparten entre cuentas;
   - en "Todas" las sucursales, la lista muestra a crédito si lo está en alguna, el plazo más corto y bloqueado si lo
     está en alguna (los filtros `credito` y `bloqueado` usan el mismo criterio);
   - a contado se borran el plazo y el cupo; el cupo, si se escribe, es mayor a cero (vacío = sin cupo);
   - las condiciones y el bloqueo los define la cuenta, no el superadmin (él solo los ve); una sucursal ajena o no
     visible responde 422 "La sucursal no existe", como en la fase 1; si la ferretería no es cliente de esa sucursal, 404;
   - guardar sin cambios no deja evento en la auditoría.
   Pruebas: 57 de punta a punta (`e2e-fase2-api.sh`) y la regresión de bonos (20).
4. ✅ **Bloqueo en pedidos y carrito**: `pedidos.Crear` revisa, dentro de la misma transacción y con `FOR SHARE` sobre
   los vínculos (un bloqueo simultáneo espera o se ve), que ninguna sucursal del carrito tenga bloqueada a la
   ferretería; si alguna la tiene, 422 `cliente_bloqueado` con `bloqueos` y no crea nada ni vacía el carrito.
   `GET /carrito` trae `bloqueos`. Pruebas: 17 de punta a punta (`e2e-fase2-bloqueo.sh`), más las del paso 3 y bonos.
5. ✅ **Panel**: tarjetas de la ficha, insignias y filtros de la lista, plazo por defecto en Sucursales.
   - Ficha: **Datos de facturación** (vista y formulario; DV calculado al escribir, buscador de municipio,
     responsabilidades con explicación, "Responsable de IVA", ubicación con "Ver en Google Maps" y "Última edición") y
     una tarjeta **Condiciones con {sucursal}** por sucursal visible (o la del selector), con el bloqueo dentro de la
     misma tarjeta en lugar de una tarjeta aparte. El formulario de bloqueo avisa que la ferretería verá el motivo.
   - La tarjeta "Datos" y el "Editar datos" del superadmin (`PUT /clientes/{id}`) se reemplazan por Datos de
     facturación, que cubre los mismos campos; queda una tarjeta **Contacto** con WhatsApp y teléfono.
   - Lista: columna **Condiciones** ("A crédito · N días", "Bloqueado", "Faltan datos") y filtros "A crédito",
     "Bloqueados" y "Faltan datos para facturar" (`?filtro=` en la URL). El documento se muestra sin la etiqueta "NIT".
   - Revisado en el navegador (escritorio y 375 px) contra el entorno aislado.
6. ✅ **Tienda**: *Mi ferretería*, ubicación y avisos de bloqueo en carrito y envío.
   - API: `GET /ferreteria`, `PUT /ferreteria/fiscal` (ignora la ubicación) y `PUT /ferreteria/ubicacion`, con el
     permiso de enviar pedidos y la ferretería de la sesión. En `PUT /clientes/{id}/fiscal`, `ubicacion` null o ausente
     conserva la que había; vacía la borra.
   - Tienda: página `/mi-ferreteria` (menú de la cuenta) con datos de facturación (vista y formulario, DV al escribir,
     buscador de municipio), "Usar mi ubicación actual" (muestra la precisión y "Comprobar en Google Maps" antes de
     guardar) y los bloqueos. Carrito y envío: aviso por sucursal con motivo, WhatsApp y "Quitar sus productos"; no deja
     continuar mientras haya bloqueos.
   - `Permissions-Policy` de la tienda pasa a `geolocation=(self)` (antes la bloqueaba del todo); `seguridad.md` lo anota.
   - Pruebas: 20 de punta a punta (`e2e-fase2-tienda.sh`). La revisión visual en el navegador queda pendiente: había un
     `next dev` de la tienda corriendo y Next no permite otro en la misma carpeta.
7. ✅ **Importación** de clientes (API y pantalla) e **invitaciones** a la tienda.
   - `POST /clientes/importar` (multipart: `csv`, `sucursal_id`, `autorizado`; `?aplicar=true`). La vista previa corre
     lo mismo en una transacción que se deshace: lo que muestra es lo que pasa. Por fila: crear, vincular (ya estaba en
     S.T.A.R), actualizar (ya era cliente de la sucursal) o error; qué campos vacíos se completan, condiciones y avisos
     (NIT deducido, misma ferretería que otra fila, documento distinto al registrado). Aplicar con errores: 422 con la
     vista. El municipio acepta código DANE, nombre o "nombre, departamento" (si hay homónimos, pide el departamento).
   - Plantilla propia (sin archivo de Siscontri): `/clientes/importar` en el panel, con explicación de columnas y la
     casilla de Ley 1581.
   - Invitaciones: `POST /clientes/{id}/invitacion` (token de 32 bytes, se guarda su hash, 7 días, anula la anterior);
     la ficha muestra la vigente. El panel arma `{VITE_TIENDA_URL}/registro?invitacion=…` con "Enviar por WhatsApp" y
     "Copiar". Tienda: `GET /auth/invitacion/{token}` y `POST /auth/registro-invitacion` (mismo límite por IP que el
     login y el registro); la cuenta queda ligada a esa ferretería, registra `acepta_datos_en` y lleva a *Mi ferretería*.
   - Pruebas: 46 de punta a punta (`e2e-fase2-importar.sh`). Panel revisado en el navegador (vista previa, aplicar e
     invitación); el registro con invitación en la tienda queda por revisar a la vista.
8. **Docs**: `contabilidad.md` (fase 2 ✅), `AGENTS.md`, `auth.md` (quién edita datos fiscales) y `scope.md`.

## 7. Verificación

En el entorno aislado, con dos sucursales y otra cuenta:

1. **DV**: NIT conocidos devuelven su DV; un DV escrito que no coincide da 422 con el correcto; un NIT con puntos o con
   `-DV` se normaliza.
2. **Unicidad**: la misma cédula y el mismo NIT con igual número conviven; dos NIT iguales chocan.
3. **Permisos**:
   - otra cuenta no ve ni edita los datos fiscales (404);
   - un perfil con solo *Clientes (ver)* ve pero no edita (403);
   - el equipo de una sucursal no edita las condiciones de otra.
4. **Bloqueo**: bloqueado en *comida*, el pedido con productos de *comida* y de la principal da 422 y no crea nada; sin
   los de *comida*, se envía. El carrito marca el grupo. Desbloquear lo deja enviar. Todo queda en la auditoría.
5. **Tienda**: la ferretería edita sus datos y su ubicación; ve el motivo de sus bloqueos y "comunícate con…", pero
   no ve plazo, cupo ni quién la bloqueó.
6. **Importación**:
   - la vista previa no cambia la base;
   - aplicar crea, vincula y actualiza lo vacío sin pisar lo lleno;
   - una fila con error impide aplicar;
   - en otra sucursal, el mismo archivo solo vincula.
7. **Municipios**: buscar "pasto" devuelve 52001; un código inexistente da 422.
8. **Invitación**:
   - el enlace crea la cuenta ligada a la ferretería correcta y no crea otra ferretería;
   - usarlo dos veces da error;
   - uno vencido o el anterior a uno nuevo no sirve;
   - una ferretería con cuenta no se puede invitar;
   - el registro normal con el mismo teléfono crea otra ferretería (no se vincula).
9. Las pruebas de bonos y de las fases anteriores siguen pasando. `go vet`, `tsc`, lint y navegador en escritorio y
   celular (375 px).

## Riesgos

- **Datos compartidos entre cuentas** (D2): una distribuidora puede corregir mal los datos de una ferretería que
  comparte con otra. Se mitiga con la auditoría (antes y después), mostrando "Última edición por {cuenta}, {fecha}" y
  validando el DV. Si pasa, la ferretería los corrige desde la tienda.
- **Archivo de Siscontri**: el formato real puede no traer tipo de documento o tipo de persona. Plan B: deducirlos
  (si el número tiene DV o 9 dígitos que empiezan por 8 o 9, NIT y jurídica) y marcar esas filas en la vista previa
  para revisión.
- **Ubicación con GPS** en la tienda: solo sirve si la ferretería la marca estando en el local. El texto lo explica y
  el panel permite corregirla.

## Preguntas para el desarrollador y Cristian (respondidas el 16 de diciembre de 2026)

1. **Archivo de Siscontri**: por ahora no hay. La importación del paso 7 usa una **plantilla CSV propia** (descargable
   desde la pantalla, con los encabezados de este plan); el mapeo de Siscontri se agrega cuando haya un archivo.
2. **D2 confirmada**: la distribuidora puede editar los datos fiscales compartidos, con auditoría.
3. **Plazo por defecto de 30 días**: confirmado.
4. **Enlace de invitación (D10)**: confirmado.
5. **Bloqueo**: la ferretería **ve el motivo** y el mensaje "Comunícate con {sucursal}" (con su WhatsApp). El
   formulario de bloqueo del panel avisa que la ferretería verá el motivo.
