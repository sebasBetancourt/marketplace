# Plan de implementación — Fase 10: intereses de mora, pérdida de bonos por mora y prueba de entrega

Fase 10 de [`contabilidad.md`](contabilidad.md) (secciones 6 y 8), la última del módulo contable. Plan del 22 de
diciembre de 2026, **implementado el 23 de diciembre de 2026**. La distribuidora todavía no respondió las preguntas
del final: se implementó con valores por defecto **seguros y configurables** (todo arranca apagado), anotados en
cada pregunta. Lo que viene después (funciones tomadas de Siscontri y cotizaciones) está en
[`retroalimentacion-siscontri.md`](retroalimentacion-siscontri.md).

## Estado de la implementación (23 de diciembre de 2026)

- [x] **Base de datos**: `00017_mora_entrega.sql` (probada arriba, abajo y arriba) y `db/queries/mora.sql`.
- [x] **Cálculo** (`internal/mora/calculo.go`) con pruebas unitarias: día por día con el saldo al final del día,
  redondeo al peso, usura mensual, desde el día siguiente al vencimiento o a lo ya resuelto.
- [x] **Tarea** (`mora.Service.Trabajar`): al arrancar y **cada hora** (no a las 2 a. m.: es idempotente y así un
  reinicio no la salta), con `pg_try_advisory_xact_lock` para que dos instancias no la corran a la vez.
- [x] **Aprobar y descartar**: con factura validada de producción, nota débito concepto 1 (`facturacion.NotaIntereses`);
  sin ella, movimiento `intereses` en la misma cuenta. Si Factus falla, la propuesta vuelve a quedar abierta.
- [x] **Pérdida de bonos** y aviso desde 5 días antes en el estado de cuenta (panel y tienda).
- [x] **Prueba de entrega**: foto y nota desde el panel (con el cobro de contado), reporte del transportista por el
  enlace de la guía, confirmar (al marcar entregado) o rechazar. Fotos en el almacenamiento privado.
- [x] **Panel**: *Cartera → Intereses de mora*, avisos en el estado de cuenta, tarjeta *Mora y entregas* en cada
  sucursal, interés propio en las condiciones del cliente, *Tasa de usura* (superadmin), prueba de entrega en el
  pedido y en la guía, aviso en *Despachos*.
- [x] **Tienda**: *Reportar entrega* con la cámara en la guía virtual, foto de la entrega en *Mis pedidos* y aviso de
  bono en riesgo en el estado de cuenta.
- [x] **Pruebas**: `e2e-fase10-mora.sh` (77 comprobaciones) y la regresión de las fases anteriores.
- [ ] Pendiente: aviso en el panel cuando la usura registrada tiene más de 35 días, y avisos por WhatsApp.

Cómo quedó la API (cambia algo respecto a la sección 2):

- `/mora/usura` (GET con sesión; POST solo el superadmin), `/mora/config`, `PUT /mora/sucursales/{id}`,
  `GET|PUT /mora/clientes/{id}/tasa`, `GET /mora/intereses`, `POST /mora/intereses/{id}/aprobar`,
  `POST /mora/intereses/aprobar` (varios), `POST /mora/intereses/{id}/descartar` y `POST /mora/calcular` (correr la
  tarea ya para la cuenta).
- `POST /pedidos/{id}/entrega` (multipart con `datos` y `foto`, o JSON), `POST /pedidos/{id}/entrega/rechazar`,
  `GET /pedidos/{id}/entrega/foto` y, para la ferretería, `GET /pedidos/mios/subpedidos/{id}/entrega/foto`.
  No hay `.../confirmar`: marcar entregado (por `/estado` o `/entrega`) confirma la reportada.
- `POST /guias/publica/{token}/entrega` (sin sesión, 5 por IP cada 10 minutos, una reportada pendiente por pedido).
- La foto obligatoria es configurable por sucursal (`sucursales.foto_entrega_obligatoria`); la entrega reportada vive
  en `entregas_subpedido` (no hizo falta `pedidos_proveedor.entrega_reportada_en`).

## Qué entrega

1. **Intereses de mora** (sección 6):
   - Tasa mensual por sucursal, con una tasa distinta opcional por cliente, nunca por encima de la **tasa de usura**.
   - Corren desde el **día siguiente al vencimiento**, sobre el saldo vencido de cada día.
   - Una tarea diaria los calcula y los deja **propuestos**. En *Cartera → Intereses por aprobar*, alguien con permiso
     los **aprueba** (se cobran) o los **descarta** con motivo.
2. **Pérdida de bonos por mora** (sección 6):
   - Cuando una cuenta lleva **N días vencida** (N por sucursal), se pierde el **bono ganado con ese pedido**, hasta
     donde alcance (movimiento `perdida_por_mora` en la billetera).
   - **Aviso previo** a la ferretería en su estado de cuenta y en la tienda: "Si no pagas antes del 20 de enero,
     pierdes $ 32.500 de bono".
3. **Prueba de entrega** (sección 8):
   - Quien entrega sube una **foto** de la guía firmada o de la mercancía recibida.
   - Desde el panel, con la foto, el pedido pasa a **entregado** (con su cobro, si es de contado).
   - El transportista sin cuenta la sube desde el enlace externo de la guía: queda **entrega reportada** y alguien de
     la distribuidora la confirma.

## Lo que ya existe y se reutiliza

- **Cartera** (fase 3): cuentas por cobrar con su vencimiento (desde la entrega), movimientos de solo inserción,
  saldo calculado, bloqueo con `pg_advisory_xact_lock` por cliente y sucursal, estado de cuenta en el panel y la
  tienda, edades.
- **Notas débito** (fase 7) con su cuenta por cobrar. El concepto **1 de la DIAN es "Intereses"**: hoy no se ofrece
  (solo 2, 3 y 4); la fase lo habilita para la mora.
- **Bonos** (fase de bonos): cada lote ganado guarda su `pedido_proveedor_id`, así se sabe qué bono salió de qué
  pedido. `ReducirLote` y `RegistrarMovimientoBilletera` ya se usan para la reversión por devolución (fase 7).
- **Trabajos periódicos**: `bonos.IniciarVencimiento` (cada hora) y `facturacion.Trabajar` (cada minuto) muestran
  el patrón; no hace falta River para esto.
- **Guía de despacho** (fase 4): enlace externo con token para el transportista, *Despachos* en el panel, y el paso a
  *entregado* con el cobro de contado (fase 5).
- **Almacenamiento privado** (`archivos.Privado`, `SOPORTES_DIR`): fotos y PDF, tipo por el contenido, sin caché.

## Hallazgos

1. **La foto de entrega no puede ir al almacenamiento público.** `contabilidad.md` dice que "usan el almacenamiento de
   imágenes que ya existe", pero ese es el de las fotos de producto, que se sirve sin sesión. Una guía firmada lleva
   nombre, cédula y firma del cliente (Ley 1581): va al **almacenamiento privado** y se sirve solo con sesión y
   permiso (y a la ferretería, la suya).
2. **No toda cuenta vencida tiene factura electrónica.** Los intereses de una cuenta con factura validada de
   producción se cobran con una **nota débito** (concepto 1). Pero hay ventas que no se facturan, y la cartera inicial
   de Siscontri no tiene factura en S.T.A.R. Propuesta: en esas, el interés aprobado crea una **cuenta por cobrar de
   intereses** (origen `intereses`, sin documento electrónico). Ver la pregunta 2.
3. **El saldo vencido cambia día a día** con los abonos. El interés se calcula **día por día** sobre el saldo de ese
   día (sumando movimientos hasta esa fecha), no sobre el saldo de hoy multiplicado por los días.
4. **Proponer cada día crea ruido.** En lugar de una propuesta por día, hay **una propuesta abierta por cuenta** que la
   tarea diaria actualiza ("intereses del 16 de diciembre al 22 de diciembre: $ 4.120"). Al aprobarla se congela hasta
   esa fecha; lo siguiente corre desde el día después.
5. **La usura es efectiva anual y la tasa de mora es mensual.** Se compara la mensual con el equivalente mensual de la
   usura: `(1 + EA)^(1/12) − 1`. La usura la certifica la Superfinanciera cada mes y se actualiza a mano.
6. **Pérdida de bono y pagos parciales.** Si el cliente abona pero la cuenta sigue vencida más de N días, el bono se
   pierde igual (la regla es por cuenta vencida, no por monto). Si el bono ya se gastó, se pierde lo que quede del lote
   ("hasta donde alcance"), igual que en la devolución. No se recupera al pagar (`contabilidad.md`, por confirmar).
7. **El cobro de contado al entregar** lo registra alguien con caja (fase 5). El transportista sin cuenta no puede
   registrar dinero en la caja: por eso su foto deja la entrega **reportada**, no *entregada*.

## Decisiones de diseño

- **D1 · Configuración de mora por sucursal**:
  - `tasa_mora_mensual` en centésimas de punto (por ejemplo, 200 = 2 %), con 0 = no cobra intereses;
  - `dias_perdida_bono` (0 = no se pierden bonos);
  - por cliente y sucursal, `tasa_mora_mensual` opcional en `proveedor_clientes` (sin ella, la de la sucursal).
- **D2 · Tasa de usura global**, en `tasas_usura (vigente_desde, tasa_ea)`, que mantiene el superadmin. Guardar una
  tasa de mora por encima del equivalente mensual de la usura vigente responde 422. Si la usura baja por debajo de una
  tasa ya guardada, la tarea calcula con la menor de las dos y lo avisa en el panel.
- **D3 · Cálculo**:
  - interés de cada día = saldo vencido del día × tasa mensual / 30; se suman sin redondear y el total se redondea
    al peso (así 10 días de $ 666,67 dan $ 6.667, no $ 6.670);
  - interés simple: nunca sobre intereses anteriores;
  - desde el día siguiente al vencimiento, hasta ayer (el día de hoy aún puede pagarse);
  - las cuentas `por entregar`, pagadas o anuladas no generan;
  - las de **saldo inicial** (Siscontri) sí, desde su vencimiento o desde la fecha de corte, lo que sea más reciente
    (ver la pregunta 3).
- **D4 · Una propuesta abierta por cuenta** (`intereses_mora`):
  - cuenta, desde, hasta, días, valor, tasa usada y estado (`propuesto → aprobado | descartado`);
  - la tarea diaria (a las 2 a. m., hora de Colombia) recalcula las propuestas abiertas y crea las que falten;
  - una cuenta que se paga deja su propuesta como está (se puede aprobar o descartar después).
- **D5 · Aprobar**:
  - si la cuenta tiene una factura validada de producción, se emite una **nota débito, concepto 1 (intereses)**, que
    sube esa cuenta (efecto de la fase 7);
  - si no, se registra un movimiento nuevo en la cartera, `intereses`, que sube el saldo de la misma cuenta, sin
    documento electrónico (ver la pregunta 2);
  - descartar pide motivo y deja el periodo cubierto, para que no vuelva a proponerse.
- **D6 · Pérdida de bono**:
  - la misma tarea diaria busca las cuentas vencidas hace N días o más con bono ganado sin perder, y reduce sus lotes
    hasta donde alcance (`perdida_por_mora`), una sola vez por cuenta;
  - el aviso previo sale en el estado de cuenta (panel y tienda) desde **5 días antes** (ver la pregunta 5), con la
    fecha límite y el valor en riesgo.
- **D7 · Prueba de entrega**:
  - tabla `entregas_subpedido`: subpedido, guía, foto (clave privada), quién (usuario o "enlace externo"), nota y
    estado (`reportada | confirmada | rechazada`);
  - desde el panel (`pedidos:gestionar` o `despachos:gestionar`): subir la foto y marcar entregado en un paso (con el
    cobro de contado, como hoy);
  - desde el enlace externo de la guía (token vigente): subir la foto y una nota → **entrega reportada**, que aparece
    en *Despachos* para confirmar (con el cobro) o rechazar;
  - la foto es **obligatoria u opcional** según la pregunta 6; la ferretería ve la suya en *Mis pedidos*;
  - el enlace externo admite una sola foto por guía, con límite de peticiones por IP (como el resto del enlace).
- **D8 · Permisos**:
  - aprobar o descartar intereses: `cartera:gestionar`;
  - configurar la mora de la sucursal: el dueño (`sucursales:administrar`);
  - la tasa de usura: el superadmin;
  - confirmar entregas: `pedidos:gestionar` (y `caja`, si hay cobro en efectivo, como hoy).

## 1. Base de datos (`00017_mora_entrega.sql`)

- `sucursales`: `tasa_mora_mensual integer NOT NULL DEFAULT 0` y `dias_perdida_bono integer NOT NULL DEFAULT 0`.
- `proveedor_clientes`: `tasa_mora_mensual integer` (opcional).
- `tasas_usura`: `vigente_desde date PRIMARY KEY`, `tasa_ea` en centésimas de punto, `creado_por`.
- `intereses_mora`:
  - `cuenta_id`, `proveedor_id`, `sucursal_id`, `cliente_id`, `desde`, `hasta`, `dias`, `valor`, `tasa_mensual`;
  - `estado`, `documento_id` (la nota débito), `motivo_descarte`, `resuelto_por` y `resuelto_en`;
  - índice único parcial: una propuesta abierta por cuenta.
- `movimientos_cartera`: tipo `intereses` (monto > 0) con `interes_id`.
- `cuentas_por_cobrar`: `bono_perdido_en timestamptz` (para no perderlo dos veces).
- `tipo_movimiento_billetera`: el valor `perdida_por_mora`, si no existe.
- `entregas_subpedido` (D7) y, en `pedidos_proveedor`, `entrega_reportada_en`.
- Permisos: sin módulos nuevos.

## 2. API

- `internal/cartera/mora.go`:
  - `CalcularIntereses(cuenta, desde, hasta)`: día por día con el saldo de cada día; con prueba unitaria;
  - `TrabajarMora(ctx)`: la tarea diaria (intereses propuestos y pérdida de bonos), con un candado de Postgres para
    que dos instancias no la corran a la vez;
  - `GET /cartera/intereses` (por aprobar, con filtros), `POST /cartera/intereses/{id}/aprobar` y
    `POST /cartera/intereses/{id}/descartar`, en lote para aprobar varios;
  - el estado de cuenta (panel y tienda) agrega los intereses propuestos y el **aviso de pérdida de bono**.
- `facturacion`: la nota débito acepta el concepto 1 (intereses), y `cartera` la emite al aprobar.
- `sucursales` y `clientes`: la tasa y los días en la configuración de la sucursal y en las condiciones del cliente.
- `proveedores` (superadmin): `GET` y `POST /admin/tasas-usura`.
- `despachos`:
  - `POST /pedidos/{id}/entrega` (multipart: foto, nota y los pagos si es de contado);
  - `POST /guias/publica/{token}/entrega` (foto y nota, sin sesión);
  - `GET /pedidos/{id}/entrega/foto` (privada; la ferretería, la suya por `/ferreteria/...`);
  - `POST /pedidos/{id}/entrega/confirmar` y `.../rechazar`.
- OpenAPI y `pnpm gen:api`.

## 3. Pantallas

- **Cartera → Intereses por aprobar**:
  - lista por cliente con el periodo, los días, la tasa y el valor;
  - aprobar uno o varios (dice si sale nota débito o va a la cuenta), descartar con motivo.
- **Estado de cuenta** (panel y tienda): intereses propuestos y aprobados, y el aviso "si no pagas antes del…, pierdes
  $ … de bono".
- **Sucursal** (configuración): tasa de mora mensual y días para perder el bono, con la usura vigente al lado.
- **Cliente** (condiciones): tasa propia opcional.
- **Superadmin**: tasas de usura por mes.
- **Pedido** (panel): *Marcar entregado* con la foto (cámara del celular) y, si es de contado, el cobro; la foto de la
  entrega en el pedido.
- **Despachos**: pestaña *Entregas reportadas* para confirmar o rechazar.
- **Guía virtual** (enlace externo, en la tienda): botón *Reportar entrega* con la cámara.
- **Mis pedidos** (tienda): la foto de su entrega.

## 4. Orden de trabajo

1. **Base de datos**: `00017_mora_entrega.sql` y sqlc.
2. **Cálculo de intereses** con pruebas unitarias (abonos en medio, usura, días, redondeo, cuentas de saldo inicial).
3. **Tarea diaria y aprobación** (nota débito concepto 1 o movimiento en la cuenta).
4. **Pérdida de bonos** y su aviso previo.
5. **Prueba de entrega** (panel y enlace externo), con la foto privada.
6. **Panel y tienda**.
7. **Docs**: `contabilidad.md` (fase 10 ✅ y el módulo contable cerrado), `AGENTS.md`, `auth.md`, `scope.md`,
   `seguridad.md` (fotos de entrega privadas) y `bonos.md`.

## 5. Verificación

1. **Intereses**:
   - una cuenta de $ 1.000.000 vencida 10 días al 2 % mensual propone $ 6.667;
   - con un abono de $ 500.000 al quinto día, la propuesta baja en lo que corresponde;
   - el día de vencimiento no cuenta y hoy tampoco;
   - una tasa por encima de la usura responde 422;
   - dos corridas el mismo día no duplican nada.
2. **Aprobar**: con factura de producción sale la nota débito (concepto 1) y sube la cuenta; sin factura, sube con el
   movimiento `intereses`; lo aprobado no se vuelve a proponer.
3. **Bonos**:
   - a los N días vencida, el lote del pedido baja y aparece `perdida_por_mora`;
   - si ya se gastó, se pierde lo que quede, sin dejar la billetera negativa;
   - no se pierde dos veces;
   - el aviso sale 5 días antes.
4. **Entrega**:
   - desde el panel, con la foto, el pedido queda entregado (y cobrado, si es de contado);
   - desde el enlace externo queda reportada, y al confirmarla queda entregada;
   - un enlace vencido no recibe fotos;
   - la foto no sale sin sesión, otra cuenta recibe 404 y la ferretería solo ve la suya.
5. **Permisos**, aislamiento entre cuentas y sucursales, y siguen pasando las pruebas de las fases anteriores.

## Riesgos

- **Cobrar intereses a los clientes del piloto** puede incomodar: por eso la tasa arranca en 0 y nada se cobra sin
  aprobación.
- **Usura desactualizada**: si nadie la actualiza, el sistema sigue con la última. El panel avisa cuando tiene más de
  35 días.
- **Fotos pesadas desde el celular**: el límite es de 10 MB, como los soportes; se puede comprimir en el navegador
  antes de subir.
- **Bonos perdidos por error** (una cuenta mal confirmada a crédito): la pérdida se revierte con un ajuste manual de
  bono, que ya existe.

## Preguntas (y lo que se implementó mientras tanto)

1. **Tasa de mora**: ¿cuánto cobran hoy de interés de mora (porcentaje mensual)? ¿A todos los clientes igual o a
   algunos distinto? ¿Lo cobran en la práctica o solo está en el papel?
   → **Arranca en 0** (no cobra). La pone el dueño en cada sucursal y, si hace falta, una distinta por cliente.
2. **Ventas sin factura**: los intereses de una cuenta que no tiene factura electrónica (o de la cartera inicial de
   Siscontri), ¿se suman a la cuenta sin documento (propuesta) o se emite una factura aparte por los intereses?
   → **Movimiento `intereses` en la misma cuenta**, sin documento electrónico.
3. **Cartera inicial de Siscontri**: ¿le corren intereses desde su vencimiento original o desde que entra a S.T.A.R?
   → **Desde que entra a S.T.A.R** (o desde el día siguiente al vencimiento, si es posterior).
4. **Días para perder el bono**: ¿5, 6 u otro número? ¿Igual en todas las sucursales?
   → **0 (no se pierde)** hasta que el dueño lo configure, por sucursal.
5. **Aviso previo**: ¿cuántos días antes se le avisa a la ferretería que va a perder el bono? ¿Solo en la tienda o
   también por WhatsApp cuando haya avisos?
   → **5 días antes**, en el estado de cuenta del panel y de la tienda. WhatsApp, cuando existan los avisos.
6. **Foto de entrega**: ¿obligatoria para marcar *entregado*, u opcional? ¿Foto de la guía firmada, de la mercancía o
   de las dos?
   → **Opcional**, con un interruptor por sucursal para volverla obligatoria. Una sola foto (de lo que sirva).
7. **Transportista**: ¿quién reparte hoy (alguien con cuenta en el panel o un tercero)? Si es un tercero, ¿basta con
   que reporte la entrega y alguien de la oficina la confirme?
   → **Sí**: el tercero reporta desde el enlace y la oficina confirma al marcar entregado (o rechaza con motivo).
   Los intereses propuestos solo se ven en el panel; la tienda solo muestra el aviso de bono.
