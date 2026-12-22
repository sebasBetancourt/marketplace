# Plan de implementación — Fases 8 y 9: documento soporte (compras) e informes

Fases 8 (**documento soporte** para compras y gastos) y 9 (**informes y exportación**) de
[`contabilidad.md`](contabilidad.md) (secciones 11 y 13), en un solo plan. Plan del 22 de diciembre de 2026, con las
respuestas del desarrollador incorporadas (al final). **Implementado el 22 de diciembre de 2026** contra un Factus falso;
el documento soporte y la nota de ajuste quedan por probar en el sandbox real junto con lo pendiente de la fase 6. Lo
que cambió respecto al plan aprobado está en **Cómo quedó**, al final del orden de trabajo.

La API de Factus se revisó en <https://developers.factus.com.co/> (versión 2, *Documentos soporte* y *Notas de ajuste a
documentos soporte*). Igual que en las fases 6 y 7, lo que el plan da por hecho de Factus se confirma con el sandbox.

## Qué entrega

**Fase 8 · Compras y documento soporte**

1. **Terceros** (a quién se le compra): persona o empresa, con sus datos fiscales. Se buscan o se crean desde la
   compra, igual que el cliente en una factura.
2. **Compras** (*Finanzas → Compras*), con dos tipos de soporte:
   - **Factura del proveedor**: el vendedor sí factura. Se registra el número, el IVA y el archivo (PDF o foto). No
     va a Factus.
   - **Documento soporte**: el vendedor no factura. El sistema lo **emite en Factus** con el rango de la sucursal.
3. **Líneas de una compra**:
   - **Mercancía**: productos de la sucursal con cantidad y costo. Al registrarla, entran al inventario como
     *entrada por compra* (motivo `ingreso`, con `costo_unitario`), y el costo promedio se recalcula.
   - **Gasto o servicio**: concepto con categoría de egreso y deducible sí/no.
4. **Pago**: de contado, sale de la caja (efectivo del turno abierto) o de una cuenta bancaria como **egreso**, por
   `caja.Registrar`. A crédito, ver la pregunta 3.
5. **Nota de ajuste** al documento soporte (devolución, anulación, rebaja o ajuste de precio), con sus efectos: la
   mercancía devuelta sale del inventario y el dinero que devuelve el vendedor entra a la caja.
6. **Integraciones**: rangos de documento soporte y de nota de ajuste por sucursal.

**Fase 9 · Informes**

7. *Finanzas → Informes*: ocho informes filtrables por **rango de fechas** y por **sucursal** (o todas las visibles,
   consolidado). Cada uno se ve en pantalla con sus totales y se **exporta a CSV**:
   ventas, recaudo, caja, egresos y compras, movimientos, cartera, IVA y documentos rechazados.

## Lo que ya existe y se reutiliza

- **Factus** (`internal/facturacion`): conexiones, token, límite de 80 por minuto, errores tipados, trabajo de
  reintento con `SKIP LOCKED`, referencia estable, PDF y XML en `archivos.Privado`, vista previa con rollback,
  reintentar y descartar. El documento soporte y la nota de ajuste son **dos tipos más** sobre ese mismo flujo.
- **Egresos** (`caja`, fase 5): categoría, deducible, beneficiario, soporte privado, medio y cuenta, anulación. Una
  compra de contado crea su egreso por el mismo camino.
- **Stock** (`stock.Registrar`, `costo_unitario`, `costo_promedio`, migración 00006): la entrada con costo y el
  promedio ponderado ya existen.
- **Cartera**: `ResumenCartera` ya calcula edades (al día, 1–30, 31–60, 61–90, más de 90) y saldo a favor **a hoy**.
- **Fechas**: `platform/fecha` (días en hora de Colombia). **CSV**: `platform/csvx` lee; falta el escritor.
- **Permisos por módulo** (`auth.Modulos`, perfiles) y el selector de sucursal del panel.

## Lo que se sabe de Factus (a confirmar con el sandbox)

- **Documento soporte**: `POST /v2/support-documents/validate`. Lleva `reference_code`, `numbering_range_id`,
  `payment_details` (forma `1` contado / `2` crédito con `due_date`, y el medio), un `provider` (el vendedor: tipo y
  número de documento, `legal_organization_code`, nombres, dirección, país y municipio) e `items` (código, nombre,
  cantidad, precio, descuento, unidad, `standard_code`, `taxes` con `code` `01` y, opcional, `withholding_taxes` con
  código y tarifa). Responde 201.
- **Nota de ajuste**: `POST /v2/adjustment-notes/validate`, con `support_document_number` y
  `correction_concept_code`, más el mismo vendedor, pagos e ítems.
- Tienen ver, listar, eliminar no validada y descargar PDF y XML, igual que las facturas. Se supone el mismo
  comportamiento ante un `reference_code` repetido (devuelve el existente) y ante un pendiente (409).
- **A confirmar**: los códigos de concepto de la nota de ajuste (según la DIAN: 1 devolución parcial, 2 anulación,
  3 rebaja o descuento, 4 ajuste de precio, 5 otros); el código de tipo de documento de los rangos de documento
  soporte y de nota de ajuste en `/v2/numbering-ranges`; cómo se manda una línea **sin IVA** (lo normal en un
  documento soporte); los códigos de retención (si entran); dónde vienen el número y el CUDS en la respuesta.

## Hallazgos (a resolver antes o durante la fase)

1. **El IVA descontable no se puede calcular hoy.** Los egresos de la fase 5 no guardan IVA. El informe de IVA
   necesita el IVA de las compras con factura del proveedor, por tarifa. Por eso la compra guarda base e IVA por
   línea, y el egreso suelto (sin compra) sigue sin IVA: no cuenta como descontable.
2. **Ventas: riesgo de contar dos veces.** Una venta puede ser un pedido entregado **y** una factura de ese pedido, o
   una venta de mostrador **y** su factura. Hay ventas que no se facturan electrónicamente. Propuesta: el informe de
   ventas tiene **dos vistas**:
   - **Comercial** (lo vendido, se facture o no): pedidos entregados y ventas de mostrador, menos devoluciones y
     anulaciones, más las facturas **directas** (que no tienen ni pedido ni venta detrás), con la columna "Factura".
   - **Fiscal** (lo reportado a la DIAN): facturas validadas de producción, más notas débito, menos notas crédito.
     Es la base del informe de IVA.
3. **"Por vendedor" no existe.** Los pedidos no tienen vendedor asignado. Lo que hay es quién lo confirmó
   (`pedido_eventos`) y quién hizo la venta de mostrador (`creado_por`). Ver la pregunta 6.
4. **Documentos de prueba**: los del sandbox **nunca** entran en los informes (decisión de la fase 6).
5. **"Proveedor" ya es la cuenta.** A quien la distribuidora le compra se llama **tercero** (`terceros`) para no
   confundirlo con `proveedores`.
6. **El estado de cartera es solo a hoy.** El informe de cartera necesita una **fecha de corte** ("¿cuánto me debían
   el 31 de diciembre?"): se suman los movimientos hasta esa fecha en lugar de todos.

## Decisiones de diseño

- **D1 · Un solo registro de documentos.** El documento soporte y la nota de ajuste van en
  `documentos_electronicos`, con `tipo` `documento_soporte` y `nota_ajuste`. Allí `cliente_id` deja de ser
  obligatorio y se agrega `tercero_id`: exactamente uno de los dos. Así se reutilizan el trabajo de reintento, la
  lista de Facturación, PDF y XML, reintentar y descartar. La alternativa (una tabla aparte) duplica todo eso.
- **D2 · La compra es la fuente; el documento soporte es su soporte.** La tabla `compras` guarda tercero, fecha,
  sucursal, soporte (factura del proveedor con número y archivo, o documento soporte con su `documento_id`), forma
  de pago, totales y líneas. Una compra con factura del proveedor nunca toca Factus.
- **D3 · Los efectos se aplican al registrar la compra, no al validar.** La mercancía ya llegó y el dinero ya salió,
  con o sin DIAN. Así funciona hoy la factura directa (fase 6). Si un documento soporte rechazado se **descarta**,
  se revierte todo: sale el stock, se anula el egreso y vuelve el dinero. Si se corrige y se reintenta, no se toca
  nada.
- **D4 · Un egreso por compra de contado.** Con categoría y deducible:
  - mercancía: la categoría *Compras de mercancía* (de partida);
  - gastos: la de su línea, y si hay varias categorías, la de mayor valor.

  El egreso apunta a la compra (`compra_id`) y no se anula por su cuenta: se anula la compra. El egreso guarda **el
  valor pagado**, es decir, el total menos las retenciones si las hay.
- **D5 · Los efectos de la nota de ajuste se aplican al validarse**, como las notas crédito:
  - mercancía devuelta → salida de inventario con el nuevo motivo `devolucion_proveedor`;
  - dinero que devuelve el vendedor → ingreso a la caja o al banco, con el origen nuevo `reintegro_compra`;
  - rebaja sobre una compra a crédito → baja lo que se debe (si hay cuentas por pagar).

  El stock **no** queda negativo por una devolución al vendedor (`stock.Registrar` ya lo impide).
- **D6 · Terceros por cuenta**, con los mismos datos fiscales y validaciones que los clientes (`platform/documento`
  para el DV, municipio DANE, `validacion.Texto`). No se comparten entre cuentas, a diferencia de las ferreterías.
- **D7 · Informes en SQL, calculados al vuelo.** No hay tablas de resumen en el piloto. Cada informe es una consulta
  sqlc con `desde`, `hasta`, `proveedor_id` y `sucursal_ids` (de la sesión). Lo de otra sucursal nunca entra. Rango
  máximo de 366 días. Se revisan los índices por fecha de cada tabla que se consulta.
- **D8 · Exportar a CSV**, que se descarga desde la API con la misma consulta:
  - UTF-8 con BOM y separador `;` (Excel en español lo abre directo);
  - montos en pesos enteros, sin separador de miles, y fechas `AAAA-MM-DD`;
  - se escribe por partes (sin cargar todo en memoria), hasta 100 000 filas;
  - el nombre del archivo lleva el informe, la sucursal y las fechas.

  Excel nativo (`.xlsx`) queda para después (pregunta 7).
- **D9 · Módulo de permisos *Informes*** (`informes:ver`, grupo Finanzas), que incluye exportar. Además, cada informe
  exige el módulo de sus datos: cartera pide `cartera:ver`, caja pide `caja:ver`, etc. Así un perfil no ve por
  Informes lo que no puede ver en su módulo. El perfil *Contador* lo recibe. *Compras* es su propio módulo
  (`compras:ver`, `compras:gestionar`).
- **D10 · Informes**:

  | Informe | Filas | Totales |
  |---|---|---|
  | **Ventas** (comercial / fiscal) | Agrupadas por día, cliente, producto o vendedor | Subtotal, descuento, IVA por tarifa (0, 5, 19) y total |
  | **Recaudo** | Por medio de pago y cuenta bancaria, por origen (mostrador, recibos, cobro de pedidos y facturas, otros ingresos) | Neto de anulaciones |
  | **Caja** | Por caja y por cuenta | Saldo inicial, entradas, salidas y saldo final del rango; turnos con su diferencia al cierre |
  | **Egresos y compras** | Por categoría y por tercero | Deducible y no deducible; base, IVA y retenciones |
  | **Movimientos** | Todo en orden cronológico: facturas, notas, recibos, ventas, compras, egresos, ingresos, traslados y anulaciones | Paginado en pantalla |
  | **Cartera** | Por cliente, a una **fecha de corte** | Edades, cupo, saldo a favor; intereses en la fase 10 |
  | **IVA** | Por tarifa | Generado (facturas + ND − NC) menos descontable (compras con factura del proveedor) |
  | **Documentos rechazados** | Facturas, notas y documentos soporte rechazados o atascados en `enviando` | Con el error de la DIAN y enlace al documento |

## 1. Base de datos (`00016_compras_informes.sql`)

- `terceros`:
  - `proveedor_id`, tipo de persona, tipo y número de documento, DV, razón social o nombres, nombre comercial,
    dirección, municipio, email, teléfono, si es responsable de IVA, `activo`, auditoría.
  - Único por `(proveedor_id, tipo_documento, numero)`.
- `compras`:
  - `proveedor_id`, `sucursal_id` (FK compuesta), `tercero_id`, `fecha` (día de Colombia);
  - `soporte` (`factura_proveedor` | `documento_soporte`), `numero_factura_proveedor`, `adjunto` (privado),
    `documento_id`;
  - `forma_pago`, `vence_en`, `pagos` (jsonb), subtotal, descuento, IVA, retenciones, total, observación;
  - `anulada_en`, `anulada_por`, `motivo_anulacion`, `creado_por`.
  - CHECKs:
    - con factura del proveedor: número obligatorio y sin `documento_id`;
    - con documento soporte: lleva `documento_id`.
- `detalle_compra`:
  - mercancía: `producto_id` (FK compuesta con la sucursal), cantidad, costo unitario sin IVA, tarifa de IVA;
  - gasto: concepto, `categoria_id`, deducible, valor, tarifa de IVA;
  - retenciones por línea (jsonb: código, tarifa y valor) si se aprueban.
- `documentos_electronicos`:
  - `tipo` agrega `documento_soporte` y `nota_ajuste`; `origen` agrega `compra`;
  - `cliente_id` y `cliente` pasan a admitir `NULL`, y se agregan `tercero_id` y `tercero` (copia fija);
  - CHECK: las facturas y notas llevan cliente; el documento soporte y la nota de ajuste, tercero;
  - la nota de ajuste apunta a su documento soporte por `factura_id` (renombrarlo ahora rompe consultas; se documenta).
- `sucursales` agrega `rango_documento_soporte_{id,prefijo}` y `rango_nota_ajuste_{id,prefijo}`.
- `egresos` agrega `compra_id`. `movimientos_caja` agrega el origen `reintegro_compra` y `compra_id`.
- `motivo_movimiento_stock` agrega `devolucion_proveedor`, y `movimientos_stock` agrega `compra_id`.
- Categoría de egreso de partida *Compras de mercancía* para las cuentas existentes y las nuevas, si no existe.
- Permisos:
  - `compras:ver`, `compras:gestionar` e `informes:ver` en la lista de asignables;
  - el perfil *Contador* recibe los tres, si nadie editó su perfil de partida.
- Índices por fecha para los informes: `documentos_electronicos (proveedor_id, validado_en)`, `compras (sucursal_id,
  fecha)`, `movimientos_caja (sucursal_id, fecha)` y `ventas_mostrador (sucursal_id, creado_en)`, solo los que
  falten.

## 2. API

**Fase 8**

- `internal/terceros`:
  - `GET /terceros?q=`, `POST /terceros`, `GET` y `PUT /terceros/{id}`;
  - con `compras:ver` para ver y `compras:gestionar` para crear y editar.
- `internal/compras`:
  - `POST /compras/vista-previa`: totales y, si es documento soporte, lo que falta del tercero y del rango, sin
    efectos (rollback, como en la factura).
  - `POST /compras`, en una transacción:
    - crea la compra y sus líneas;
    - registra la entrada de stock con su costo;
    - registra el egreso con `caja.Registrar` si es de contado;
    - si es documento soporte, crea el documento `enviando` y el trabajo lo envía.
  - `GET /compras`, `GET /compras/{id}`, `GET /compras/{id}/adjunto`.
  - `POST /compras/{id}/anular`: solo con factura del proveedor o con un documento soporte descartado. Uno validado
    se corrige con una nota de ajuste.
- `facturacion`:
  - `factus.Facturador` agrega los dos tipos al `Cuerpo` (`provider` en lugar de `customer`, y retenciones);
  - `NotaAjuste` (como `NotaCredito`) y `efectosNotaAjuste`;
  - `Descartar` de un documento soporte revierte la compra (D3);
  - `Rangos` y `ConfigurarSucursal` agregan los dos rangos nuevos.
- `stock`: el motivo `devolucion_proveedor`, que solo nace de una nota de ajuste.

**Fase 9**

- `internal/informes`:
  - un handler por informe, `GET /informes/{nombre}?desde=&hasta=&sucursal=&agrupar=&vista=`, que devuelve JSON con
    filas y totales;
  - el mismo con `formato=csv` descarga el archivo (D8), con `Content-Disposition: attachment`, sin caché y con
    auditoría (`informe_exportado`, con el nombre y el rango, nunca los datos);
  - `platform/csvx` agrega el escritor (BOM, `;`, escape, por partes);
  - el límite de peticiones de exportación es más bajo que el de lectura.
- OpenAPI con todo, y `pnpm gen:api` en los dos frontends.

## 3. Pantallas

- **Finanzas → Compras**:
  - **Lista**: fecha, tercero, soporte (número de la factura del proveedor o del documento soporte, con su estado),
    total y forma de pago.
  - **Nueva compra**:
    - tercero (buscar o crear ahí mismo, como el cliente en la factura);
    - soporte: *El vendedor me dio factura* (número y archivo) o *Emitir documento soporte*;
    - líneas de mercancía (buscador de productos de la sucursal, cantidad, costo) y de gasto (concepto, categoría,
      deducible, valor);
    - IVA por línea;
    - pago, con los mismos campos de pago de la caja;
    - vista previa → *Registrar compra*.
  - **Detalle**: líneas, egreso, entradas de inventario, documento soporte (PDF, XML, estado y notas de ajuste).
- **Facturación**: la lista y el detalle muestran también los documentos soporte y las notas de ajuste (filtro por
  tipo). El botón *Nota de ajuste* sale en el documento soporte validado.
- **Integraciones**: los dos rangos nuevos en la configuración de la sucursal.
- **Finanzas → Informes**:
  - una página con las tarjetas de los informes que el perfil puede ver;
  - cada informe tiene filtros arriba (rango con atajos *Este mes*, *Mes pasado*, *Este año* y *Personalizado*;
    sucursal o *Todas*; agrupar o vista según el informe), la tabla con totales al pie y el botón *Exportar CSV*;
  - los filtros van en la URL para compartir el enlace;
  - en celular, la tabla se desplaza dentro de su tarjeta.
- **Grupos del menú** (`diseno.md`): Compras e Informes pasan de "Las que vienen" a "Secciones de hoy" en Finanzas.

## 4. Orden de trabajo

**Fase 8**

1. ⏳ **Prueba en el sandbox** del documento soporte y la nota de ajuste: pendiente de las credenciales reales (con lo
   de la fase 6). Lo que hay que confirmar está en *Lo que se sabe de Factus*.
2. ✅ **Base de datos**: `00016_compras_informes.sql` y sqlc, probada arriba, abajo y arriba.
3. ✅ **Terceros**: API (`/terceros`) y pantallas (lista en *Compras → Terceros*, ficha, y alta desde la compra).
4. ✅ **Compras con factura del proveedor**: stock con su costo y promedio ponderado, egreso por lo pagado, IVA por
   línea, archivo privado y anulación (la mercancía sale y el egreso se anula).
5. ✅ **Documento soporte**: tipos nuevos en `Facturador` (el vendedor va como `provider`, con retenciones por línea),
   rangos en Integraciones, emisión desde la compra y descarte con reversión de la compra.
6. ✅ **Nota de ajuste** (conceptos 1 a 5) con sus efectos.
7. ✅ **Panel**: *Finanzas → Compras* (lista, registrar, detalle), notas de ajuste en el documento y rangos nuevos.

**Fase 9**

8. ✅ **Escritor CSV** (`platform/csvx`) y `internal/informes` (filtros, permisos, límite de exportación y auditoría).
9. ✅ **Informes**: los ocho, más **vendedores** (respuesta 6).
10. ✅ **Panel**: *Finanzas → Informes* (una página por informe, con filtros en la URL y *Exportar CSV*) y
    *Ventas → Vendedores*.
11. ✅ **Docs**: `contabilidad.md`, `AGENTS.md`, `auth.md`, `scope.md`, `seguridad.md` y `diseno.md`.

Pruebas: 43 de punta a punta de compras y 43 de informes y vendedores contra el Factus falso, pruebas unitarias del
cuerpo para Factus, las retenciones y el CSV, y siguen pasando las de las fases anteriores.

**Cómo quedó** (lo que cambió respecto al plan):

- **D5 · La nota de ajuste mueve el stock y el dinero al crearse**, no al validarse, igual que la compra (D3): así puede
  responder 422 si la mercancía ya no está. Si se rechaza y se descarta, se revierte.
- **Retenciones** (respuesta 2): se eligen al registrar la compra (retención en la fuente, de IVA o de ICA, con su
  tarifa) y se aplican a todas las líneas; Factus las recibe por línea. El egreso sale por lo pagado.
- **Informes con dos niveles de permiso**: `informes:ver` para verlos e `informes:exportar` para descargarlos (en lugar
  de un solo permiso). Contador y Cajero reciben los dos (respuesta 8), además de Compras completo (respuesta 5).
- **Vendedores** (respuesta 6): tabla `vendedores` de la cuenta, opcionalmente enlazada a un usuario del equipo. Cada
  cliente puede tener uno asignado por sucursal. Al confirmar un pedido (o vender en el mostrador) se copia el del
  cliente o, si no tiene, el de quien confirma o vende; en el pedido se puede corregir. El informe agrupa por él.
- **Ventas comercial**: las notas crédito y débito sobre facturas de pedidos o directas cuentan (corrigen lo vendido);
  las del mostrador no (ya está la devolución). En la vista fiscal, una nota se atribuye a quien la emitió.
- **Cartera**: la fecha de corte es la fecha final del rango.
- **Una compra con documento soporte rechazado** cuenta en egresos y compras hasta que se descarte: el dinero ya salió.
- La copia del tercero en el documento va en la misma columna `cliente` (así la lista y el detalle de Facturación
  sirven sin cambios), y `cliente_id` admite `NULL` solo en documentos de compras.

## 5. Verificación

1. **Compra de mercancía con factura del proveedor**: el stock sube y el costo promedio se recalcula (5 a 800 + 10 a
   1000 → 933). El egreso sale del turno, y sin caja abierta, una compra en efectivo responde 422.
2. **Documento soporte**: reenviar no duplica, y una caída a mitad de camino termina `validada` por el trabajo. Si
   se rechaza y se descarta, se revierte todo: sale el stock, se anula el egreso y la caja vuelve a cuadrar.
3. **Nota de ajuste**: una devolución parcial saca el stock y registra el reintegro; con más de lo que hay, responde
   422; una rebaja solo ajusta el dinero.
4. **Anular**: una compra con documento soporte validado no se anula; con factura del proveedor, sí, y se revierte
   todo.
5. **Informes, cuadres**:
   - el recaudo del rango coincide con la suma de los movimientos de caja de entrada;
   - el saldo final de caja coincide con `SaldosCuentas`;
   - la cartera al corte de hoy coincide con `ResumenCartera`;
   - la vista fiscal coincide con la suma de los documentos validados;
   - el IVA generado coincide con la vista fiscal;
   - una venta de mostrador facturada cuenta **una sola vez** en la vista comercial.
6. **Permisos**: otra cuenta u otra sucursal nunca entra en un informe ni en su CSV; sin `cartera:ver`, el informe de
   cartera responde 403; los documentos de prueba no aparecen.
7. **CSV**: Excel en español lo abre con tildes y columnas bien; un nombre con `;` o comillas no rompe las columnas;
   una celda que empieza por `=`, `+`, `-` o `@` se escapa (inyección de fórmulas).
8. Siguen pasando las pruebas de las fases anteriores. Navegador en escritorio y en celular (375 px).

## Riesgos

- **Inyección de fórmulas en el CSV**: un nombre de cliente como `=HYPERLINK(...)` se ejecutaría en Excel. Se
  antepone `'` a las celdas que empiezan por `=`, `+`, `-`, `@`, tabulador o retorno.
- **Informes lentos** con meses de datos: rango máximo, índices y exportación por partes. Si hace falta, se
  precalcula más adelante (con medición).
- **Doble conteo de ventas** (hallazgo 2) si no se separan las dos vistas.
- **Dependencia del sandbox**: el documento soporte tiene supuestos de Factus sin probar, como la factura.
- **El contador puede esperar más**: libros auxiliares, PUC o medios magnéticos están fuera de alcance. Los CSV son
  la exportación para su software.

## Preguntas

1. **Compras con factura del proveedor**: ¿las registramos también en Compras (con IVA, para el IVA descontable y el
   costo del inventario), o la fase 8 es **solo** el documento soporte y esas compras siguen como egresos sueltos?
   Recomiendo registrarlas: sin eso el informe de IVA queda a medias.
2. **Retenciones en el documento soporte**: ¿le practican retención en la fuente (o de IVA o ICA) a quien les vende
   sin factura? Si sí, ¿con qué tarifas? Entrarían como líneas manuales (código y tarifa), y el egreso sale por lo
   pagado.
3. **Compras a crédito**: ¿la distribuidora le compra a crédito a alguien a quien le haga documento soporte o le
   reciba factura? Si sí, hacen falta **cuentas por pagar** (saldo por tercero, pagos y vencimientos), que es otra
   pieza. Propuesta: en esta fase solo contado, y las cuentas por pagar después.
4. **Documento soporte semanal**: la DIAN permite un solo documento por semana para las compras a una misma persona
   natural. ¿Les sirve, o siempre es uno por compra? Propuesta: uno por compra.
5. **Quién compra**: ¿el perfil *Contador* registra compras y emite documentos soporte? ¿El *Cajero* también, por
   las compras pequeñas en efectivo?
6. **Vendedor en el informe de ventas**: ¿"vendedor" es quien confirmó el pedido y quien hizo la venta de mostrador,
   o tienen vendedores asignados por cliente (y hay que agregarlos)?
7. **Formato de exportación**: ¿basta con CSV (se abre en Excel), o el contador necesita `.xlsx` nativo o un formato
   para importar en su programa contable (¿cuál usa?)?
8. **Quién ve los informes**: ¿el dueño y el *Contador*? ¿Alguien más (el perfil *Cartera* ve el de cartera, el
   *Cajero* el de caja)?
9. **Informes extra**: además de los ocho de `contabilidad.md`, ¿quieren alguno de inventario (valor del inventario,
   productos más vendidos, rotación) o de clientes (frecuencia de recompra)? Son métricas que el negocio ya marcó
   como importantes, pero no están en el alcance de la fase 9.

## Respuestas del desarrollador (22 de diciembre de 2026)

1. Las compras con factura del proveedor se registran en el mismo módulo, con su IVA.
2. Retenciones: las ponen al crear el documento soporte (las opciones de Factus).
3. Cuentas por pagar: después. Por ahora, solo compras de contado.
4. Un documento soporte por compra.
5. El Cajero también registra compras.
6. Hay que agregar los vendedores: a veces es el asignado al cliente, a veces quien vende, a veces los dos.
7. Basta con CSV.
8. Ven los informes el dueño, el Contador y el Cajero.
9. Informes extra: por ahora no.

