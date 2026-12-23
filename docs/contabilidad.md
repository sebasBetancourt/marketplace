# Módulo contable y sucursales

**Versión 3, 15 de diciembre de 2026.** Alcance cerrado con Cristian en dos rondas de preguntas. Es la fuente de verdad
del módulo, como `bonos.md` lo es de los bonos. Los detalles menores que se definen al implementar están en
[Por confirmar al implementar](#por-confirmar-al-implementar).

## Objetivo

Que cada proveedor lleve toda su operación dentro de S.T.A.R, dividida en **sucursales**, sin pasar datos a mano a
otro sistema (hoy usan **Siscontri**):

1. **Facturar electrónicamente** a la DIAN por medio de **Factus**, con las líneas sacadas del pedido.
2. **Vender a crédito** y llevar la **cartera** con abonos, intereses, cupos y saldo a favor.
3. **Recibos**: de caja por cada pago y de pago final (paz y salvo) cuando la deuda queda en cero.
4. **Despachar** con una guía de despacho firmada y, más adelante, con foto de entrega.
5. **Vender en mostrador** (lo más común en la ferretería) descontando stock.
6. Llevar la **caja completa**: ingresos, egresos y gastos deducibles, por cuenta bancaria.
7. **Informes** por periodo y por sucursal.

La contabilidad completa (plan de cuentas, asientos, estados financieros, declaraciones) **no** se construye: se
exporta para el contador. Ver [Fuera de alcance](#fuera-de-alcance).

## Decisiones

| Tema | Decisión |
|---|---|
| Datos fiscales por sucursal | **Totalmente configurable** por cuenta: cada sucursal usa los datos de la cuenta (NIT, Factus, cuentas bancarias) o los suyos propios. |
| Qué divide la sucursal | **Todo**: catálogo, stock, pedidos, ventas, clientes con su cartera y cupo, billetera de bonos y contabilidad. |
| Sucursal en la tienda | Cada sucursal se ve como un **vendedor aparte**, con su nombre y su página. |
| Permisos | El dueño de la cuenta crea usuarios y les asigna **módulos**, **nivel** y **sucursales**, con perfiles reutilizables (*Cajero*, *Cartera*, *Despachador*, *Contador*). |
| Cuentas bancarias | Por sucursal o compartidas. Cada transferencia dice **a qué cuenta entró**. |
| Medios de pago | **Efectivo y transferencia.** Los cheques quedan para otra versión. |
| Plazo de crédito | Por cliente, **personalizable** en días (sugeridos: 15, 30 y 90). Corre **desde la entrega**. |
| Cupo | Máximo por cliente y sucursal. Superarlo avisa, no bloquea. |
| Intereses de mora | **Tasa personalizable.** Corren desde el día siguiente al vencimiento. El sistema **los propone y alguien los aprueba**. |
| Pérdida de bonos por mora | Se pierde **solo el bono ganado con esa factura**, cuando la factura lleva **N días vencida**. N es **personalizable** (ej.: 5 o 6 días). |
| Bloqueo de pedidos | **Manual**: existe la opción de bloquear a un cliente, nunca se activa sola. |
| Aprobación del crédito | La distribuidora decide **en cada pedido** si va de contado o a crédito. |
| Saldo a favor | Sí: un pago de más, un anticipo o una nota crédito sobre una factura pagada. |
| Bono en la factura | **Descuento comercial antes del IVA**, como ya funciona en los pedidos. No cambia nada de lo construido. |
| Billetera de bonos | **Una por sucursal**. |
| Guía de despacho | Recibo con productos, cantidades, descuento, totales, datos del cliente, enlace a Google Maps y dos firmas. Después, foto de entrega para pasar a *entregado*. |
| Facturación | Al **entregar** el pedido, o antes a mano (fase 6). Se puede facturar **una parte** o **varios pedidos** del mismo cliente en una factura. |
| Ventas de mostrador | Cada venta lleva un **mini recibo interno**. Por ahora no van a la DIAN. Sin lector de código de barras ni impresora térmica. |
| Devolución con nota crédito | El producto **vuelve al inventario** con un **aviso**, y el bono ganado con lo devuelto **se descuenta**. Si el cliente ya lo gastó, **se deja así**. |
| Documento soporte | Para compras de mercancía **y** para gastos y servicios. |
| Caja | Completa: ingresos, egresos y gastos deducibles. |
| Factus | Cuenta y plan a cargo de Sebastián. |

## Glosario

| Término | Qué es |
|---|---|
| **Proveedor (cuenta)** | La empresa o persona que usa S.T.A.R. Ya existe (`proveedores`). |
| **Sucursal** | Unidad de negocio de la cuenta, con su propio catálogo, stock, pedidos, clientes, bonos y contabilidad. En la tienda es un vendedor. Ej.: *Ferretería*, *Distribuidora de ferretería*, *Distribuidora de comida*. |
| **Perfil fiscal** | NIT, razón social, régimen, conexión Factus y rango de numeración. Una sucursal usa el de la cuenta o uno propio. |
| **Conexión Factus** | Credenciales de una cuenta de Factus. |
| **Rango de numeración** | Prefijo y consecutivos autorizados por la DIAN, consultados en Factus. |
| **Factura de venta** | Documento electrónico validado por la DIAN. Por ahora solo la **estándar**. |
| **Nota crédito / débito** | Corrigen una factura validada: la crédito disminuye (devolución, anulación) y la débito aumenta (intereses, ajustes). |
| **Documento soporte** | Lo que se emite al **comprar** a quien no factura. Tiene nota de ajuste. |
| **Cuenta por cobrar** | Lo que un cliente debe por una venta a crédito. |
| **Recibo de caja** | Constancia de un pago recibido, numerada por sucursal. |
| **Recibo de pago final** | Paz y salvo de una cuenta por cobrar, con todos sus abonos. |
| **Guía de despacho** | Documento de entrega de un pedido, con firmas. |
| **Venta de mostrador** | Venta directa en el punto, sin pedido en la tienda, con mini recibo interno. |
| **Egreso** | Salida de dinero: gasto, servicio, compra o pago a un proveedor de la distribuidora. |

## 1. Sucursales

### Qué divide

- Una cuenta tiene **una o varias sucursales**. Al migrar, cada cuenta existente queda con una sucursal *Principal* y
  todo lo actual pasa a ella.
- **Cada producto pertenece a una sucursal**, con su stock, sus precios y sus reglas de bono.
- **En la tienda, cada sucursal es un vendedor aparte**: su nombre, su página y su grupo en el carrito. El pedido de
  una ferretería se divide en un subpedido **por sucursal**, igual que hoy entre proveedores.
- **Clientes por sucursal**: cada sucursal tiene su propia relación con el cliente ("Mis clientes"), sus condiciones
  de crédito, su cupo, su cartera y su **billetera de bonos**. Lo ganado en una sucursal solo se usa en esa sucursal.
- Cada documento (factura, nota, recibo, guía, venta de mostrador, egreso) pertenece a **una sucursal**, con sus
  propios **consecutivos**.
- Los informes se ven por sucursal o consolidados para la cuenta.

### Perfil fiscal configurable

Cada sucursal elige, por separado:

| Qué | Opciones |
|---|---|
| NIT y razón social | Los de la cuenta, o propios. |
| Conexión Factus | La de la cuenta, otra compartida, o una propia. |
| Rango de numeración de facturas | Siempre se elige por sucursal (mismo prefijo compartido o uno propio). |
| Cuentas bancarias | Cuáles de las cuentas registradas recibe. Una cuenta bancaria puede servir a varias sucursales. |
| Reglas de cartera | Tasa de interés de mora, días para perder el bono y plazo por defecto para clientes nuevos. |

## 2. Usuarios y permisos por módulo

Hoy los permisos son fijos por rol (`proveedor`, `operador_pedidos`). Con este módulo:

- El **dueño** de la cuenta (rol `proveedor`) sigue teniendo todo.
- El dueño crea **usuarios de su equipo** y les marca:
  - **Módulos**: Pedidos, Catálogo, Stock, Clientes, Bonos, Facturación, Cartera y recibos, Caja y egresos,
    Mostrador, Despacho, Informes, Configuración.
  - **Nivel** en cada módulo: *ver* o *gestionar*.
  - Los módulos se agrupan por lo que hacen, en el menú y en los perfiles: **Ventas** (pedidos, despachos, clientes,
    bonos y mostrador), **Inventario** (catálogo y stock), **Finanzas** (cartera, facturación, caja y egresos, compras
    e informes) y **Administración** (usuarios, sucursales y configuración, solo del dueño). Ver `docs/diseno.md`.
  - **Sucursales** a las que tiene acceso.
- **Perfiles** que el dueño guarda y reutiliza. Vienen cuatro de partida, editables: *Cajero* (mostrador y caja),
  *Cartera* (clientes, cartera y recibos), *Despachador* (pedidos y despacho) y *Contador* (facturación, caja e
  informes). Desde la fase 9, Cajero y Contador también registran compras y ven y exportan informes.
- La API valida módulo, nivel y sucursal en **cada** petición; el panel solo oculta lo que no corresponde.
- El rol `operador_pedidos` actual pasa a ser un perfil.
- Todo cambio de permisos queda en la auditoría.

## 3. Clientes

### Datos fiscales (de la ferretería, compartidos)

Se completan una vez, en la ficha del cliente (panel) o en *Mi ferretería* (tienda):

- Tipo de persona, tipo y número de documento con **dígito de verificación** (calculado y validado con el algoritmo
  de la DIAN). El documento es único por **tipo y número**.
- Razón social o nombres y apellidos, y nombre comercial.
- Responsabilidades fiscales (O-13, O-15, O-23, O-47 o "no aplica") y si es responsable de IVA.
- Municipio con **código DANE** (tabla `municipios`, DIVIPOLA), dirección y teléfono.
- **Correo de facturación** (si falta, se usa el email).
- **Ubicación** (opcional) para el enlace de Google Maps de la guía: en el panel se pega el enlace o las coordenadas;
  en la tienda, "Usar mi ubicación actual" con el GPS del celular.

Los editan la propia ferretería, cualquier cuenta que la tenga como cliente (`clientes:administrar`) y el superadmin.
Cada cambio queda en la auditoría con el antes y el después, y la ficha muestra "Última edición por {cuenta}".
La ficha avisa "Faltan datos para facturar: …" (tipo de persona, documento, municipio o correo); **no bloquea
pedidos**: se exigirán al facturar (fase 6).

### Condiciones comerciales (por sucursal)

- **Forma de pago habitual**: contado o crédito.
- **Plazo** en días (personalizable).
- **Cupo máximo**.
- **Bloqueado para pedidos nuevos**: manual, con motivo obligatorio. La ferretería sigue viendo precios y armando el
  carrito, pero no puede enviarle pedidos a esa sucursal: el carrito y el envío muestran el **motivo** y el WhatsApp
  de la sucursal, y la API responde 422 `cliente_bloqueado`.

Las edita quien tiene `clientes:administrar` en esa sucursal (en la fase 3 pasan al módulo Cartera). A crédito sin
plazo se usa el **plazo por defecto de la sucursal** (30 días si no se cambia). Todo queda en la auditoría.

## 4. Facturas de venta

### Desde pedidos

1. En *Facturación → Nueva*, se busca por **número de pedido** o por **cliente**, que muestra sus pedidos
   confirmados con lo pendiente por facturar.
2. Se eligen uno o **varios pedidos del mismo cliente y sucursal**, y las líneas se llenan solas desde
   `detalle_pedido`: producto, unidad, precio acordado sin IVA e IVA por producto.
3. Se puede **facturar una parte**: por línea se ajusta la cantidad, sin pasar de lo pendiente. El sistema lleva por
   línea cuánto se ha facturado.
4. El **bono** aplicado al pedido va como **descuento comercial antes del IVA**, repartido en proporción a las líneas
   (igual que hoy en el pedido). En una factura parcial va la parte proporcional.
5. Se elige **forma de pago**:
   - **Contado**, con el medio de pago (efectivo o transferencia, con su cuenta bancaria).
   - **Crédito**, con vencimiento según el plazo del cliente. Si supera el **cupo**, avisa y pide confirmar.
6. Vista previa con totales → **Emitir**. Se guardan número, CUFE, QR, PDF y XML.

### Factura manual

Para ventas que no vienen de la tienda: productos del catálogo de la sucursal (descuentan stock como una venta de
mostrador) o conceptos libres. Una venta de mostrador también se puede convertir en factura.

### Reglas

- La factura **copia** los datos del cliente y de las líneas al emitir.
- Estados: `borrador → enviando → validada` o `→ rechazada` (con los mensajes de la DIAN para corregir y reenviar).
- Una factura validada **no se edita ni se borra**: se corrige con nota crédito o débito.
- Cada envío lleva un **código de referencia único** (nuestro id): un reintento no crea dos facturas en la DIAN.
- Si Factus no responde, la factura queda en `enviando` y un trabajo la reconsulta.
- Se envía al correo de facturación del cliente y queda en *Mis pedidos* de la tienda.

**Cómo quedó (fases 6 y 7):**

- *Facturación → Nueva factura* tiene dos modos: **desde pedidos** (uno o varios del mismo cliente, sucursal y forma
  de pago, total o por cantidades, con el bono como descuento proporcional) y **directa** (productos que descuentan
  stock y conceptos libres; de contado entra a la caja, a crédito crea la cuenta por cobrar). La venta de mostrador
  se factura desde su recibo, y el cliente se busca o se registra ahí mismo.
- Se factura **al entregar** (el pedido lo ofrece: "¿lo facturas ahora?") o antes, a mano, desde que está confirmado.
- La vista previa dice qué datos fiscales faltan y se completan sin salir; no hay estado `borrador`. Una rechazada se
  corrige y se reintenta, o se **descarta** (la directa devuelve el stock y la caja).
- La cuenta por cobrar apunta al documento (`documento_id`) y su número es el de la factura o la nota débito.
- Los documentos de **prueba** (sandbox) nunca tocan la cartera ni llegan a la tienda.

## 5. Notas crédito y débito

- Siempre sobre una **factura validada** de la misma sucursal.
- **Nota crédito**: devolución total o parcial (por línea y cantidad), descuento posterior o anulación.
  - En devolución o anulación, el producto **vuelve al inventario** con un movimiento de stock, y se muestra el aviso
    ("Volvieron 12 Martillo 16 oz al inventario de Ferretería").
  - Si el pedido **ganó bono**, el bono de lo devuelto **se descuenta** de la billetera hasta donde alcance el saldo.
    Si el cliente ya lo gastó, no se cobra la diferencia.
  - Si la factura estaba a crédito, **disminuye la cuenta por cobrar**. Si ya estaba pagada, el valor queda como
    **saldo a favor**.
- **Nota débito**: intereses de mora (sección 6), fletes o ajustes de precio. Si estaba a crédito, **aumenta la
  cuenta por cobrar**.

**Cómo quedó (fase 7):** los efectos se aplican **cuando la DIAN valida** la nota. La nota débito de una factura de
contado crea una cuenta por cobrar. La devolución en el mostrador de una venta facturada queda con un **aviso de nota
pendiente** en la venta; la nota crédito se emite a mano y solo cubre lo devuelto.

## 6. Cartera (ventas a crédito)

- Cada **pedido confirmado a crédito** crea una **cuenta por cobrar** con valor, vencimiento y saldo (no depende de la
  factura: hay ventas que no se facturan electrónicamente; si se facturan, la cuenta se liga a la factura). Vence a
  partir de la **entrega**. El contado no crea cuenta por cobrar.
- El total se **congela al confirmar** con la misma regla con que la API calcula el pedido (bono como descuento antes
  del IVA, repartido por línea; IVA por línea, redondeado al peso).
- El **saldo nunca se escribe a mano**: total − abonos − saldo a favor aplicado (+ notas débito − notas crédito, fase
  7). Cada cambio queda en un **historial de solo inserción**; un error se corrige con una reversión.
- Estados (se calculan con la fecha de Colombia, no se guardan): `por entregar` (confirmada, aún sin vencimiento),
  `al día`, `vencida`, `pagada`, `anulada`. Por entregar ya cuenta en el cupo usado, pero no en las edades.
- Una cuenta se **anula** con motivo solo si no tiene abonos (por ejemplo, se confirmó a crédito por error).
- **Saldo a favor** (por cliente y sucursal): pagos de más, anticipos y saldos iniciales de Siscontri (y notas crédito
  sobre facturas pagadas, fase 7). Se aplica a una cuenta o se registra su devolución (el egreso de caja llega en la
  fase 5).

### Intereses de mora

- **Tasa personalizable** por sucursal (porcentaje mensual), con opción de una tasa distinta por cliente. El sistema
  no deja guardar una tasa por encima de la **tasa de usura** vigente, que se actualiza a mano en la configuración.
- Corren desde el **día siguiente al vencimiento**, sobre el saldo vencido.
- Una tarea diaria calcula los intereses y los deja como **propuestos**. En *Cartera → Intereses por aprobar*,
  alguien con permiso los **aprueba** (se emite la nota débito) o los **descarta** con motivo.

### Pérdida de bonos por mora

- Cuando una factura lleva **N días vencida** (N personalizable por sucursal; ej.: 5 o 6), se pierde el **bono ganado
  con esa factura** (el de los pedidos que incluye).
- Se registra en la billetera como movimiento `perdida_por_mora`, hasta donde alcance el saldo.
- Al cliente se le avisa antes, en su estado de cuenta: "Si no pagas antes del 20 de enero, pierdes $ 32.500 de bono".

### Vistas

- **Estado de cuenta por cliente**: cuentas, pagos, saldo, vencido, saldo a favor y cupo, por sucursal. Se imprime (o
  se guarda como PDF) desde el navegador.
- **Edades de cartera**: por entregar, al día, 1–30, 31–60, 61–90 y más de 90 días vencidos, con el recaudo del mes.
- **Cupo**: usado (incluye lo por entregar) y disponible por cliente y sucursal.
- En la tienda, la ferretería ve su **estado de cuenta** con cada sucursal, **con su cupo**.

## 7. Recibos de caja y recibo de pago final

**Registrar un pago:**

1. Desde la cartera del cliente → *Registrar pago*.
2. Valor, fecha, **medio de pago** (efectivo o transferencia), **cuenta bancaria** de destino si es transferencia, y
   referencia.
3. Se aplica a una o varias facturas. Por defecto, primero a la que vence antes. Lo que sobra queda como saldo a favor.
4. Se genera un **recibo de caja** numerado por sucursal, sin huecos (`RC-0001`; el prefijo se configura por
   sucursal), con el saldo de cada cuenta antes y después. Se imprime desde el navegador.

**Recibo de pago final**: cuando una cuenta por cobrar llega a cero, se genera solo un recibo con la factura, **cada
abono con su fecha, valor, medio y cuenta**, las notas e intereses aplicados y la leyenda de pagada.

Reglas:

- Un recibo **no se borra**: se **anula** con motivo y se revierte su efecto (los abonos vuelven y se quita el saldo a
  favor que dejó; si ese saldo ya se usó, no se puede anular). Conserva su número. Queda en la auditoría.
- Dos pagos del mismo cliente en la misma sucursal se registran uno detrás del otro: ningún saldo queda negativo.
- El recaudo de contado se registra en **Caja** (sección 10), no en cartera.

## 8. Guía de despacho

Un documento por subpedido (o por factura parcial) que sirve de recibo de entrega.

**Contenido:**

- Sucursal, número de guía (`GD-0001`), pedido y factura si existe, fecha.
- **Cliente**: razón social, NIT, teléfono, dirección y **enlace a Google Maps** (por la ubicación marcada o, si no
  hay, por la dirección).
- **Tabla de productos**: producto, cantidad, precio unitario, descuento y total por línea.
- **Totales**: subtotal, **total sin descuento**, el descuento por separado y el **total con descuento**.
- **Dos firmas**: quien **despachó** y el **cliente** que recibe (nombre, cédula y firma). Del despachador solo van
  nombre, cédula y firma. Se imprime en dos copias (cliente y distribuidora).

**Versión virtual** para quien reparte: la misma guía en el celular, con el botón de Google Maps para navegar hasta
la entrega. Es un enlace, no un mapa incrustado, así que la CSP no cambia.

**Cómo quedó (fase 4):**

- Una guía **vigente** por subpedido **confirmado**. Generarla **no cambia el estado**: el pedido sigue *confirmado*
  hasta que alguien lo marca *entregado*. Si algo cambia, se **anula** con motivo y se genera otra con número nuevo.
- Es un **documento fijo**: al generarla se copian el cliente, la dirección, el enlace de Maps, las líneas (con el
  descuento del bono que le tocó a cada una) y los totales. Imprimirla otro día da lo mismo.
- Numeración por sucursal con **prefijo configurable** (`GD` por defecto), sin huecos.
- **Enlace externo** para un transportista sin cuenta (`/guia/{token}` en la tienda): sin el documento del cliente ni
  los precios por línea, con el total a cobrar si es de contado. Deja de servir a los 7 días, al entregar el pedido,
  al anular la guía o al generar otro.
- **Despachos** en el panel: lo confirmado sin entregar, con su guía, Maps y antigüedad. La ferretería ve
  "Despachado" y su guía en *Mis pedidos*.
- Falta confirmar con la distribuidora si el formato impreso (dos copias en una hoja) le sirve tal cual.

**Prueba de entrega (fase posterior)**: quien entrega sube una **foto** de la guía firmada o de la mercancía recibida,
y con eso el pedido pasa a **entregado**. Las fotos usan el almacenamiento de imágenes que ya existe.

## 9. Ventas de mostrador

El punto de venta de la sucursal, pensado para la *Ferretería*:

- Pantalla rápida: buscar producto por nombre o SKU, cantidad, total y **medio de pago**. Cliente opcional.
- Cada venta **descuenta el stock** de la sucursal y registra el ingreso en la caja.
- Genera un **mini recibo interno** numerado (`VM-0001`) que se puede imprimir o descargar. No va a la DIAN.
- Si el cliente pide factura, la venta se **convierte en factura electrónica** desde ahí mismo.
- **Cierre de caja** por turno o día: ventas por medio de pago, efectivo esperado contra contado, y diferencia.

El sistema queda preparado para que, cuando lo definan con el contador, estas ventas también puedan salir como
documento equivalente electrónico (POS).

## 10. Caja: ingresos y egresos

- **Ingresos**: recibos de caja, ventas de mostrador y otros ingresos (con concepto).
- **Egresos**: gastos, servicios, compras de mercancía y pagos a proveedores de la distribuidora. Cada egreso tiene:
  - Sucursal, fecha, valor, medio de pago y cuenta bancaria de salida.
  - **Categoría** (arriendo, servicios públicos, transporte, nómina, compras, etc.; configurable).
  - **Deducible** sí/no, con su soporte: factura del proveedor adjunta o **documento soporte** emitido.
  - Archivo adjunto (foto o PDF).
- Saldo por **caja (efectivo)** y por **cuenta bancaria**.

**Cómo quedó (fase 5):**

- **Una caja por sucursal**, por turnos: se abre con una base y se cierra contando; si no cuadra, la nota es
  obligatoria. Todo el efectivo pasa por el turno abierto: sin caja abierta no se vende en el mostrador ni se recibe
  un pago en efectivo.
- **Registro de solo inserción** (`movimientos_caja`): ventas, recibos, cobros de pedidos, otros ingresos, egresos,
  devoluciones, anulaciones, traslados (consignar o retirar del banco) y saldos iniciales. El saldo nunca se guarda.
- **Mostrador**: siempre de contado y sin bonos; precio de la sucursal, negociable solo a la baja; vende aunque el
  sistema diga que no hay stock (queda anotado el descuadre); pago en uno o dos medios con vueltas; mini recibo
  `VM-0001` (prefijo configurable), que se imprime si el cliente lo pide. Se anula hasta 2 días después; después, se
  registran devoluciones parciales.
- **Pedidos de contado**: al entregarlos se registra el cobro y entra a la caja.
- **Egresos**: los registra quien vende o maneja la caja; categorías de partida más las que se agreguen; deducible
  sí/no; el soporte (foto o PDF) se guarda en un almacenamiento **privado** (`SOPORTES_DIR`). El documento soporte
  emitido llega en la fase 8.
- La venta de mostrador se factura desde su recibo (fase 6). Falta: los **informes** de caja y egresos (fase 9).

## 11. Documento soporte

- Para compras a quien no factura: mercancía, gastos o servicios.
- Se registra el vendedor (persona o empresa, con sus datos), concepto, valor y retenciones si aplican, y se envía a
  Factus.
- Si es **mercancía**, se eligen productos de la sucursal y cantidades: al emitir, entran al inventario como *entrada
  por compra* con su costo.
- Si es **gasto o servicio**, crea el **egreso** deducible correspondiente.
- Tiene su **nota de ajuste**.

**Cómo quedó (fase 8):** *Finanzas → Compras*. Una compra es a un **tercero** (persona o empresa de la cuenta, con
sus datos fiscales) y tiene uno de dos soportes: la **factura del proveedor** (número, IVA y archivo privado, no va a
Factus) o el **documento soporte**, que se emite en Factus con la fecha de hoy. Sus líneas son mercancía (entra al
inventario con su costo y recalcula el costo promedio) o gastos (con categoría de egreso y deducible sí/no). Las
**retenciones** (en la fuente, de IVA o de ICA, con su tarifa) se eligen al registrarla. Solo de contado por ahora:
el pago sale de la caja o del banco como un **egreso** por lo pagado (total menos retenciones), que se anula con la
compra. El stock y el dinero se mueven al registrarla; si el documento soporte se rechaza y se **descarta**, la
compra se anula y se revierte. La **nota de ajuste** (devolución, anulación, rebaja, ajuste de precio u otros) saca
del inventario lo devuelto y registra lo que devuelve el vendedor, también al crearse. Las cuentas por pagar quedan
para después.

## 12. Factus

- Cada cuenta registra **una o varias conexiones** de Factus; cada sucursal elige cuál usa y su rango de numeración.
- Credenciales OAuth2 de Factus **cifradas** con `AUTH_ENCRYPTION_KEY`; nunca vuelven al navegador.
- Al guardar, se prueban las credenciales y se traen los rangos de numeración.
- Ambientes: **pruebas** y **producción**, por conexión.
- El token se renueva solo.
- Documentos: factura de venta, nota crédito, nota débito, documento soporte y nota de ajuste.
- Todo pasa por una interfaz `Facturador` en Go, para poder cambiar de proveedor sin tocar el resto.
- Solo la API llama a Factus; el navegador no, así que la CSP no cambia.

**Cómo quedó (fases 6 y 7):** las conexiones se administran en *Administración → Integraciones* (solo el dueño):
nombre, versión de la API (v2), ambiente (sandbox o producción), credenciales y *Probar*, que trae los rangos. Cada
sucursal elige conexión y los rangos de factura, nota crédito y nota débito; pasarla a producción pide confirmarlo y
queda en la auditoría. Un trabajo cada minuto reintenta los documentos que quedaron `enviando`. Las URL de Factus
se pueden cambiar con `FACTUS_URL_SANDBOX` y `FACTUS_URL_PRODUCCION` (por defecto, las reales).

## 13. Informes

Filtrables por **rango de fechas** y **sucursal** (o consolidado); exportables a CSV/Excel:

| Informe | Qué muestra |
|---|---|
| **Ventas** | Facturas, notas y ventas de mostrador: subtotal, descuentos, IVA por tarifa y total. Por cliente, producto y vendedor. |
| **Recaudo** | Ingresos por **medio de pago** y por **cuenta bancaria**. |
| **Caja** | Ingresos, egresos y saldo por caja y por cuenta; cierres de caja. |
| **Egresos** | Por categoría, deducibles y no deducibles. |
| **Movimientos** | Todo en orden cronológico: facturas, notas, recibos, ventas, egresos y anulaciones. |
| **Cartera** | Saldo por cliente, vencido y por vencer, edades, cupos, saldos a favor e intereses. |
| **IVA** | IVA generado (ventas) y descontable (compras con soporte), por tarifa. |
| **Documentos rechazados** | Facturas y notas con error de la DIAN. |

**Cómo quedó (fase 9):** *Finanzas → Informes*, una página por informe con los filtros en la URL y **Exportar CSV**
(UTF-8 con BOM y punto y coma, para Excel en español). Las ventas tienen dos vistas: **comercial** (lo vendido, se
facture o no; cada venta cuenta una vez) y **fiscal** (lo reportado a la DIAN, base del informe de IVA), y se agrupan
por día, cliente, producto, **vendedor** o sucursal. La cartera se ve a una **fecha de corte**. Los documentos de
prueba nunca entran. Cada informe pide, además de *Informes*, el módulo de sus datos (la cartera pide Cartera, por
ejemplo). Los **vendedores** son de la cuenta y se asignan a cada cliente por sucursal; el pedido y la venta de
mostrador copian el suyo (o el de quien confirma o vende) y se puede corregir en el pedido.

## 14. Migración desde Siscontri

- **Clientes** con datos fiscales y condiciones: importación por CSV a una sucursal, con vista previa (hecha en la
  fase 2, con plantilla propia; el mapeo de las columnas de Siscontri se agrega cuando haya un archivo exportado).
  Las ferreterías importadas entran a la tienda con un **enlace de invitación** de un solo uso.
- **Cartera abierta** (hecha en la fase 3, con plantilla propia): cada factura pendiente de Siscontri entra como cuenta
  por cobrar de *saldo inicial*, con su número original, fecha, vencimiento y saldo. No se reenvía a la DIAN. La
  misma factura no se importa dos veces.
- **Saldos a favor** iniciales (en la misma importación).
- **Productos y stock** por sucursal: ya existe la importación por CSV; se agrega la columna de sucursal.
- Se define una **fecha de corte** por sucursal (octubre de 2027): lo anterior queda en Siscontri, lo nuevo en
  S.T.A.R. La importación rechaza facturas posteriores al corte.

## 15. Impacto en lo que ya existe

| Módulo actual | Cambio |
|---|---|
| Productos y stock | Columna `sucursal_id`; movimientos e importaciones CSV por sucursal. |
| Pedidos | El subpedido se divide por **sucursal**. La bandeja del panel filtra por sucursal. |
| Tienda | Cada sucursal es un **vendedor**: página propia, agrupación en el carrito y en *Mis pedidos*. |
| Clientes | "Mis clientes" pasa a ser por sucursal. Datos fiscales, ubicación, condiciones de crédito y bloqueo. |
| Bonos | Reglas y **billetera por sucursal**. La billetera actual de cada proveedor pasa a su sucursal *Principal*. Nuevos movimientos: `perdida_por_mora` y reversión por devolución. |
| Bono en el pedido | Sin cambios: sigue como descuento antes del IVA. |
| Permisos | De roles fijos a módulos, niveles y sucursales por usuario. |
| Despacho | El transportista reporta la entrega con foto desde la guía y la oficina la confirma (fase 10). |

## 16. Fases

Las primeras no dependen de la DIAN, así que la distribuidora puede usarlas mientras se configura Factus.

1. ✅ **Sucursales y permisos por módulo.** Productos, stock, pedidos, clientes y bonos por sucursal; vendedor por
   sucursal en la tienda. Es la base de todo lo demás. Hecha el 16 de diciembre de 2026; detalle en
   [`plan-fase1-sucursales.md`](plan-fase1-sucursales.md).
2. ✅ **Datos fiscales y condiciones de crédito del cliente**, y migración de clientes (CSV con plantilla propia e
   invitaciones a la tienda). Hecha el 16 de diciembre de 2026; detalle en
   [`plan-fase2-clientes.md`](plan-fase2-clientes.md).
3. ✅ **Cartera, recibos de caja y saldo a favor**, con la importación de la cartera inicial (plantilla propia).
   Hecha el 21 de diciembre de 2026; detalle en [`plan-fase3-cartera.md`](plan-fase3-cartera.md).
4. ✅ **Guía de despacho** (impresa en dos copias y virtual con Google Maps, enlace externo para el transportista y
   módulo de permisos *Despachos*). Hecha el 22 de diciembre de 2026; detalle en
   [`plan-fase4-despacho.md`](plan-fase4-despacho.md).
5. ✅ **Mostrador y caja** (mini recibo, ingresos, egresos con soporte, cierres de caja, saldos por cuenta y cobro de
   los pedidos de contado al entregar). Hecha el 22 de diciembre de 2026; detalle en
   [`plan-fase5-mostrador-caja.md`](plan-fase5-mostrador-caja.md).
6. ✅ **Factus en pruebas**: conexiones, rangos y facturas desde pedidos (completas, parciales y agrupadas), mostrador
   y directas.
7. ✅ **Factus en producción**, notas crédito y débito (con devolución a inventario y reversión de bono).
   Implementadas el 22 de diciembre de 2026 contra un Factus falso; falta probarlas con el sandbox real y emitir la
   primera factura de producción acompañada. Detalle en [`plan-fase6-7-facturacion.md`](plan-fase6-7-facturacion.md).
8. ✅ **Documento soporte** para compras y gastos (compras con factura del proveedor o con documento soporte,
   retenciones y nota de ajuste).
9. ✅ **Informes y exportación** (ocho informes, CSV y vendedores).
   Implementadas el 22 de diciembre de 2026 contra un Factus falso; el documento soporte y su nota quedan por probar en
   el sandbox real. Detalle en [`plan-fase8-9-compras-informes.md`](plan-fase8-9-compras-informes.md).
10. ✅ **Intereses de mora, pérdida de bonos por mora y prueba de entrega con foto.** Implementada el 23 de
    diciembre de 2026 con valores por defecto apagados (tasa 0, sin pérdida de bono, foto opcional) mientras la
    distribuidora responde; detalle en [`plan-fase10-mora-entrega.md`](plan-fase10-mora-entrega.md).

**Con la fase 10 queda completo el módulo contable** (falta probar Factus contra el sandbox real).

**Después del módulo contable**: lo que se decidió traer del sistema que usa hoy la distribuidora (listas de precios
por cliente, presentaciones, cotizaciones desde el panel, costo de ventas y estado de resultados, cuentas por pagar,
inventario, rutas y comisiones) está en [`retroalimentacion-siscontri.md`](retroalimentacion-siscontri.md), con su plan de implementación en
[`plan-fases-11-15.md`](plan-fases-11-15.md).

## Fuera de alcance (por ahora)

- Contabilidad completa: PUC, asientos, balances, estados financieros y declaraciones. Se exporta.
- **Cheques** (otra versión).
- Documento equivalente electrónico POS para mostrador (hasta que lo definan con el contador).
- Lector de código de barras e impresora térmica.
- Factura de exportación, nómina electrónica y RADIAN (factura como título valor y factoring).
- Pagos en línea (Wompi, MercadoPago).
- Conciliación bancaria automática.

## Por confirmar al implementar

Detalles que no cambian el diseño y se resuelven en la fase correspondiente:

- Si el bono perdido por mora **se recupera** cuando el cliente paga (propuesta: no).
- ~~Formato de numeración de las ventas de mostrador~~: decidido en la fase 5, prefijo configurable por sucursal,
  `VM` por defecto (como `RC` y `GD`).
