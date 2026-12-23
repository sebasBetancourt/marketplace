# Retroalimentación de Siscontri — funciones para S.T.A.R

El 22 de diciembre de 2026 se recorrió el sistema que usa hoy la distribuidora (**Siscontri**), con la cuenta de prueba
del desarrollador (plan gratuito), para ver qué tiene en **pedidos, productos y contabilidad** que S.T.A.R todavía no.
Este documento deja anotado lo que se decidió traer y en qué orden. Es una **hoja de ruta para aprobar**: cada bloque
tendrá su plan de implementación (`plan-faseN-*.md`) antes de construirse, con sus preguntas para la distribuidora.

Lo que no se pudo ver: *Contabilidad*, *Cartera*, *Tesorería*, *Nómina* y *DIAN* salen como "Acceso denegado" en el
plan gratuito. Lo que se dice de ellos sale de los menús.

> Documento interno. No copiar a servicios externos ni documentación pública (el concepto del negocio es confidencial).

## Lo más importante: Siscontri ya tiene una red B2B

En *Configuración → Ecosistema B2B*, una empresa se activa "para que otros negocios puedan ver tu catálogo y
comprarte", con un grupo de precios propio para la red (`precio_b2b`). También tiene un **marketplace** con
promociones (precio tachado, "Ofertas de hoy"). Es la misma idea de S.T.A.R: hay que tenerlo presente como
**competencia directa**. Lo que hoy diferencia a S.T.A.R: la tienda donde la ferretería pide y **negocia** el pedido,
los **bonos** con billetera, el estado de cuenta en la tienda y que todo contacto pasa por el sistema.

## Lo que S.T.A.R ya tiene a la par

Facturación electrónica con Factus, notas crédito y débito, documento soporte y nota de ajuste, caja y cuadre,
egresos, cartera con recibos, saldo a favor y estado de cuenta, mostrador, guía de despacho, sucursales, permisos por
perfil, vendedores e informes con CSV.

## Lo que falta, por área

### Pedidos y ventas

| Función en Siscontri | Qué haría S.T.A.R | Bloque |
|---|---|---|
| **Cotizaciones** como documento, con informe de productos cotizados | Ver *Cotizaciones desde el panel*, abajo | B |
| **Rutas de preventa** por vendedor: clientes asignados, visitas, efectividad (visitas con venta), mapa | Rutas con clientes y orden de visita; el vendedor registra la visita (con o sin pedido) | E |
| **Reparto**: cargar facturas y pedidos a vehículos por día, ruta o vendedor; impresión masiva | Planilla de cargue por vehículo con sus guías; imprimir todas | E |
| **Comisiones** por rol, por categoría o por producto | Porcentaje por vendedor, categoría o producto; informe de comisiones sobre lo cobrado o lo vendido | E |
| **Separados**: mercancía reservada con abonos que se convierte en factura | Reserva de stock con abonos (más para el mostrador de la *Ferretería*) | Después |
| **Retención en la fuente en ventas** e informe de ventas con retefuente | Retenciones que le practican los clientes, en la factura y la cartera | Después |
| **Obsequios** | Línea con precio cero que descuenta stock, con su informe | Después |
| Importar ventas | Para la migración desde Siscontri | Con la migración |

### Productos e inventario

| Función en Siscontri | Qué haría S.T.A.R | Bloque |
|---|---|---|
| **Grupos de precio** (Mayorista, Detallista…) editables en una grilla tipo Excel, asignados a cada cliente | Listas de precios por sucursal; cada cliente con su lista; la tienda y el pedido usan la del cliente | A |
| **Varias unidades por producto** (unidad, caja, paquete) con equivalencia y precio propio | Presentaciones: se vende por caja o por unidad; el stock se lleva en la unidad base | A |
| **Precio por margen**: costo, % de utilidad (multiplicada o dividida) y precio de venta; el precio incluye o no el IVA | Sugerir el precio desde el costo promedio y un margen por producto o categoría | A |
| **Actualizar precios en bloque** | Subir o bajar un % por categoría o marca, con vista previa | A |
| Etiquetas imprimibles, más vendidos, productos solicitados | Etiquetas con código de barras; informe de más vendidos; "solicitados" = lo que piden y no hay | D |
| **Bodegas y ubicación física** (estante, rack, posición) | Ubicación por producto y sucursal | D |
| **Tomas de inventario** por bodega | Conteo por lote de productos (no uno por uno), con diferencias y ajuste al cerrar | D |
| **Traslados** entre sucursales | Salida de una sucursal y entrada en otra, con su documento | D |
| Código de barras, lotes, seriales y vencimiento | Código de barras primero (búsqueda en mostrador); lotes después | D |
| Combos y variaciones (talla, medida) | Kits que descuentan sus componentes; variaciones para tornillería por medida | Después |
| **Promociones** con precio tachado en la tienda | Precio de oferta con vigencia, visible en la tienda | Después |
| Grupo contable por producto | Llega con la contabilidad completa (fuera de alcance) | — |

### Contabilidad

| Función en Siscontri | Qué haría S.T.A.R | Bloque |
|---|---|---|
| **Estado de resultados**: ventas netas, **costo de ventas** (CMV) e ingresos por categoría, margen bruto, gastos, utilidad operativa | Informe nuevo: el costo de cada venta sale del costo promedio al venderse | C |
| Estado financiero, beneficio del periodo, **resultados por producto** | Margen por producto y por categoría | C |
| **Pagos a proveedores y abonos a compras a crédito** | **Cuentas por pagar**: compras a crédito, pagos (egresos) y vencimientos por tercero | C |
| **Devoluciones de compras** con factura del proveedor | Devolución parcial: sale la mercancía y baja lo pagado o lo debido | C |
| Anticipos, cuadres y diferencias de caja | Ya están (saldo a favor, cierre de caja) | — |
| Auditoría contable, productos "sin parametrizar", contabilidad completa (PUC), tesorería, nómina | Fuera de alcance: se exporta para el contador | — |

### Clientes (terceros)

| Función en Siscontri | Qué haría S.T.A.R | Bloque |
|---|---|---|
| **Leads / prospectos** e **historias** (seguimiento comercial) | Prospectos (sin cuenta en la tienda) y notas de seguimiento; base para las cotizaciones | B |
| **Sucursales de terceros** (varias sedes de un cliente) | Varias direcciones de entrega por cliente | B |
| Terceros unificados (un registro es cliente, proveedor o empleado) | Hoy clientes y terceros van aparte; se evalúa unirlos al hacer cuentas por pagar | C |
| Declarante y retención en la ficha del tercero | Retenciones por defecto en el tercero (se precargan en la compra) | C |

## Cotizaciones desde el panel (pedido del desarrollador)

Además de la negociación que ya existe (el pedido en `en_negociacion`, que empieza la ferretería), la distribuidora
debe poder **hacerle una cotización a un cliente desde el panel**, por iniciativa propia:

- Se elige el **cliente** (uno de "Mis clientes" o un **prospecto** que todavía no tiene cuenta), la sucursal, los
  productos con cantidades y precios (los de la lista del cliente, negociables), la **validez** (por ejemplo, 15 días)
  y una nota.
- Numeración por sucursal (`COT-0001`), estados `borrador → enviada → aceptada | rechazada | vencida`, y un documento
  imprimible o en PDF desde el navegador.
- Se **envía** por WhatsApp (enlace) y queda en la tienda, en *Mis cotizaciones*, donde la ferretería la **acepta**:
  al aceptarla nace el **pedido** con esos precios (ya confirmado o para confirmar, según se decida). A un prospecto,
  el enlace lo invita a crear su cuenta (como las invitaciones de la fase 2).
- Se puede **duplicar** y **convertir en pedido** desde el panel sin esperar al cliente (cuando acepta por teléfono).
- Informes: **productos cotizados**, cotizaciones por vendedor y **tasa de conversión** (cotizado contra vendido).
- No mueve stock ni cartera hasta que se convierte en pedido. Todo contacto pasa por el sistema, como el resto.

## Orden propuesto

Después de terminar la contabilidad (**fase 10**: intereses de mora, pérdida de bonos por mora y prueba de entrega,
[`plan-fase10-mora-entrega.md`](plan-fase10-mora-entrega.md)):

| Bloque | Qué | Por qué en este orden |
|---|---|---|
| **A** | Listas de precios por cliente, presentaciones (caja/unidad), precio por margen y actualización en bloque | Lo más visible para una ferretería mayorista; antes hay que preguntar cómo maneja hoy sus listas |
| **B** | Cotizaciones desde el panel, prospectos y varias direcciones por cliente | Usa las listas de precios del bloque A |
| **C** | Costo de ventas y estado de resultados, cuentas por pagar, devoluciones de compras | El costo promedio ya existe desde la fase 8 |
| **D** | Inventario: código de barras, tomas de inventario, traslados, ubicaciones, etiquetas | Ordena la bodega antes de crecer |
| **E** | Rutas de preventa, reparto por vehículo y comisiones de vendedores | El más grande; después del piloto |
| Después | Separados, retefuente en ventas, obsequios, combos y variaciones, promociones, lotes | Según lo pida la operación |

El plan de implementación de los bloques A a E (fases 11 a 15) está en [`plan-fases-11-15.md`](plan-fases-11-15.md).

Preguntas que hay que hacerle a la distribuidora antes del bloque A: ¿cuántas listas de precios maneja y para quién?
¿vende por caja y por unidad los mismos productos? ¿cómo pone hoy el precio (margen sobre el costo)? ¿qué productos
cotiza más y cómo envía hoy las cotizaciones?
