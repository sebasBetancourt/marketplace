package facturacion

// Notas crédito y débito (fase 7, D11 y D12) y lo que cada documento mueve al
// validarse: la cuenta por cobrar de una factura directa a crédito, el stock y
// el bono de lo devuelto, la cartera y el saldo a favor.

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion/factus"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// Conceptos de corrección de la DIAN.
const (
	NCDevolucionParcial = 1
	NCAnulacion         = 2
	NCRebaja            = 3
	NCAjustePrecio      = 4

	NDIntereses   = 1 // intereses de mora (fase 10): solo los emite la aprobación de intereses
	NDGastos      = 2
	NDCambioValor = 3
	NDOtros       = 4
)

type LineaNota struct {
	DetalleID int64  `json:"detalle_id"` // la línea de la factura (nota crédito)
	Cantidad  int32  `json:"cantidad"`   // devolución parcial
	Valor     int64  `json:"valor"`      // rebaja o ajuste: valor sin IVA
	Nombre    string `json:"nombre"`     // nota débito: el concepto
	IvaPct    int16  `json:"iva_pct"`    // nota débito
}

type NuevaNota struct {
	Concepto int         `json:"concepto"`
	Lineas   []LineaNota `json:"lineas"`
	Motivo   string      `json:"motivo"`
}

// facturaParaNota: la factura validada de la cuenta, con su emisor para el tipo de nota.
func (s *Service) facturaParaNota(ctx context.Context, q *db.Queries, actor auth.Sesion, id int64, tipo string) (db.ObtenerDocumentoRow, db.EmisorDeSucursalRow, error) {
	f, err := s.documentoDeCuenta(ctx, q, actor, id)
	if err != nil {
		return f, db.EmisorDeSucursalRow{}, err
	}
	if f.Tipo != factus.Factura || f.Estado != "validada" {
		return f, db.EmisorDeSucursalRow{}, validacion.Nuevo("factura", "Las notas se hacen sobre una factura validada")
	}
	e, err := emisor(ctx, q, f.SucursalID, tipo)
	return f, e, err
}

func pagosDeNota(f db.ObtenerDocumentoRow, total int64) []pagoDoc {
	var pagos []pagoDoc
	_ = json.Unmarshal(f.Pagos, &pagos)
	medio := "efectivo"
	if len(pagos) > 0 {
		medio = pagos[0].Medio
	}
	if f.FormaPago == "credito" && f.VenceEn.Valid {
		return []pagoDoc{{Credito: true, Medio: medio, Valor: total, Vence: f.VenceEn.Time.Format("2006-01-02")}}
	}
	return []pagoDoc{{Medio: medio, Valor: total}}
}

func (s *Service) NotaCredito(ctx context.Context, actor auth.Sesion, facturaID int64, in NuevaNota, m auth.Meta) (Documento, error) {
	motivo, err := validacion.Texto("motivo", in.Motivo, maxObservacion, true)
	if err != nil {
		return Documento{}, validacion.Nuevo("motivo", "Escribe el motivo de la nota")
	}
	if in.Concepto < NCDevolucionParcial || in.Concepto > NCAjustePrecio {
		return Documento{}, validacion.Nuevo("concepto", "Elige el concepto: devolución, anulación, rebaja o ajuste de precio")
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		f, e, err := s.facturaParaNota(ctx, q, actor, facturaID, factus.NotaCredito)
		if err != nil {
			return err
		}
		filas, err := q.LineasDocumento(ctx, f.ID)
		if err != nil {
			return err
		}
		porID := map[int64]db.LineasDocumentoRow{}
		for _, l := range filas {
			porID[l.ID] = l
		}
		var lineas []linea
		devolver := func(l db.LineasDocumentoRow, cant int32) {
			n := linea{DetalleFacturaID: ptr(l.ID), ProductoID: ptrInt8(l.ProductoID), Codigo: l.Codigo, Nombre: l.Nombre,
				Unidad: l.UnidadDian, Cantidad: cant, Precio: l.Precio, IvaPct: l.IvaPct,
				Descuento: proporcion(l.Descuento, l.Devuelto+cant, l.Cantidad) - proporcion(l.Descuento, l.Devuelto, l.Cantidad)}
			n.calcular()
			lineas = append(lineas, n)
		}
		switch in.Concepto {
		case NCAnulacion:
			for _, l := range filas {
				if quedan := l.Cantidad - l.Devuelto; quedan > 0 {
					devolver(l, quedan)
				}
			}
		case NCDevolucionParcial:
			vistas := map[int64]bool{}
			for _, ln := range in.Lineas {
				l, ok := porID[ln.DetalleID]
				if !ok || vistas[ln.DetalleID] {
					return validacion.Nuevo("lineas", "Una de las líneas no es de esta factura")
				}
				vistas[ln.DetalleID] = true
				if ln.Cantidad <= 0 || ln.Cantidad > l.Cantidad-l.Devuelto {
					return validacion.Nuevof("lineas", "%s: se pueden devolver hasta %d", l.Nombre, max(l.Cantidad-l.Devuelto, 0))
				}
				devolver(l, ln.Cantidad)
			}
		default: // rebaja o ajuste de precio: un valor sin IVA por línea
			prefijo := map[int]string{NCRebaja: "Rebaja", NCAjustePrecio: "Ajuste de precio"}[in.Concepto]
			for _, ln := range in.Lineas {
				l, ok := porID[ln.DetalleID]
				if !ok {
					return validacion.Nuevo("lineas", "Una de las líneas no es de esta factura")
				}
				if ln.Valor <= 0 || ln.Valor > l.Base {
					return validacion.Nuevof("lineas", "%s: el valor va entre $1 y la base de la línea", l.Nombre)
				}
				n := linea{DetalleFacturaID: ptr(l.ID), Codigo: l.Codigo, Nombre: prefijo + ": " + l.Nombre, Unidad: "94",
					Cantidad: 1, Precio: ln.Valor, IvaPct: l.IvaPct}
				n.calcular()
				lineas = append(lineas, n)
			}
		}
		if len(lineas) == 0 {
			return validacion.Nuevo("lineas", "No hay nada que corregir en esta factura")
		}
		cliente := ClienteFactura{}
		_ = json.Unmarshal(f.Cliente, &cliente)
		t := sumar(lineas)
		if id, _, err = crearDoc(ctx, q, nuevoDoc{
			ProveedorID: f.ProveedorID, SucursalID: f.SucursalID, Emisor: e, Tipo: factus.NotaCredito, FacturaID: &f.ID,
			Concepto: int16(in.Concepto), Cliente: cliente, FormaPago: f.FormaPago, Pagos: pagosDeNota(f, t.Total),
			Observacion: motivo, Lineas: lineas, UsuarioID: actor.UsuarioID,
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor.UsuarioID, f.ProveedorID, auditoria.DocumentoEmitido, "documento_electronico", id, m, map[string]any{
			"tipo": factus.NotaCredito, "factura": f.Numero.String, "concepto": in.Concepto, "total": t.Total,
		})
		return nil
	})
	if err != nil {
		return Documento{}, err
	}
	s.Enviar(ctx, id)
	return s.Obtener(ctx, actor, id)
}

func (s *Service) NotaDebito(ctx context.Context, actor auth.Sesion, facturaID int64, in NuevaNota, m auth.Meta) (Documento, error) {
	if in.Concepto != NDGastos && in.Concepto != NDCambioValor && in.Concepto != NDOtros {
		return Documento{}, validacion.Nuevo("concepto", "Elige el concepto: gastos por cobrar, cambio del valor u otros")
	}
	return s.notaDebito(ctx, actor, facturaID, in, m)
}

// NotaIntereses: la nota débito (concepto 1, intereses) de unos intereses de
// mora aprobados (fase 10). Sin IVA: los intereses de mora no lo causan.
func (s *Service) NotaIntereses(ctx context.Context, actor auth.Sesion, facturaID, valor int64, desde, hasta string, m auth.Meta) (Documento, error) {
	concepto := fmt.Sprintf("Intereses de mora del %s al %s", desde, hasta)
	return s.notaDebito(ctx, actor, facturaID, NuevaNota{
		Concepto: NDIntereses, Motivo: concepto, Lineas: []LineaNota{{Nombre: concepto, Valor: valor}},
	}, m)
}

func (s *Service) notaDebito(ctx context.Context, actor auth.Sesion, facturaID int64, in NuevaNota, m auth.Meta) (Documento, error) {
	motivo, err := validacion.Texto("motivo", in.Motivo, maxObservacion, true)
	if err != nil {
		return Documento{}, validacion.Nuevo("motivo", "Escribe el motivo de la nota")
	}
	if len(in.Lineas) == 0 || len(in.Lineas) > maxLineas {
		return Documento{}, validacion.Nuevo("lineas", "Agrega lo que se cobra")
	}
	var lineas []linea
	for _, ln := range in.Lineas {
		nombre, err := validacion.Texto("lineas", ln.Nombre, 200, true)
		if err != nil || ln.Valor <= 0 || ln.Valor > precioMaximo {
			return Documento{}, validacion.Nuevo("lineas", "Cada concepto necesita nombre y valor")
		}
		if ln.IvaPct != 0 && ln.IvaPct != 5 && ln.IvaPct != 19 {
			return Documento{}, validacion.Nuevo("lineas", "El IVA es 0, 5 o 19 %")
		}
		n := linea{Codigo: "CONCEPTO", Nombre: nombre, Unidad: "94", Cantidad: 1, Precio: ln.Valor, IvaPct: ln.IvaPct}
		n.calcular()
		lineas = append(lineas, n)
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		f, e, err := s.facturaParaNota(ctx, q, actor, facturaID, factus.NotaDebito)
		if err != nil {
			return err
		}
		cliente := ClienteFactura{}
		_ = json.Unmarshal(f.Cliente, &cliente)
		t := sumar(lineas)
		if id, _, err = crearDoc(ctx, q, nuevoDoc{
			ProveedorID: f.ProveedorID, SucursalID: f.SucursalID, Emisor: e, Tipo: factus.NotaDebito, FacturaID: &f.ID,
			Concepto: int16(in.Concepto), Cliente: cliente, FormaPago: f.FormaPago, Pagos: pagosDeNota(f, t.Total),
			Observacion: motivo, Lineas: lineas, UsuarioID: actor.UsuarioID,
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor.UsuarioID, f.ProveedorID, auditoria.DocumentoEmitido, "documento_electronico", id, m, map[string]any{
			"tipo": factus.NotaDebito, "factura": f.Numero.String, "concepto": in.Concepto, "total": t.Total,
		})
		return nil
	})
	if err != nil {
		return Documento{}, err
	}
	s.Enviar(ctx, id)
	return s.Obtener(ctx, actor, id)
}

// ---------------------------------------------------------------------------
// Efectos al validarse
// ---------------------------------------------------------------------------

func (s *Service) aplicarEfectos(ctx context.Context, q *db.Queries, d db.DocumentoParaEnviarRow, numero string) error {
	switch d.Tipo {
	case factus.Factura:
		if d.Origen.String == "directa" && d.FormaPago == "credito" {
			return crearCuenta(ctx, q, d, "factura", numero)
		}
		return nil
	case factus.NotaCredito:
		return s.efectosNotaCredito(ctx, q, d, numero)
	case factus.NotaDebito:
		return efectosNotaDebito(ctx, q, d, numero)
	}
	return nil
}

// crearCuenta: la cuenta por cobrar de una factura directa a crédito o de una nota débito.
func crearCuenta(ctx context.Context, q *db.Queries, d db.DocumentoParaEnviarRow, origen, numero string) error {
	doc, err := q.ObtenerDocumento(ctx, d.ID)
	if err != nil {
		return err
	}
	if doc.Total <= 0 {
		return nil
	}
	plazo, err := q.PlazoCliente(ctx, db.PlazoClienteParams{SucursalID: d.SucursalID, ClienteID: d.ClienteID.Int64})
	if err != nil {
		return err
	}
	_, err = q.CrearCuentaDocumento(ctx, db.CrearCuentaDocumentoParams{
		ProveedorID: d.ProveedorID, SucursalID: d.SucursalID, ClienteID: d.ClienteID.Int64, Origen: origen,
		DocumentoID: pgtype.Int8{Int64: d.ID, Valid: true}, Numero: texto(numero),
		Fecha: pgtype.Date{Time: fecha.Hoy(), Valid: true}, PlazoDias: pgtype.Int4{Int32: plazo, Valid: true},
		Subtotal: doc.Subtotal, Descuento: doc.Descuento, Iva: doc.Iva, Total: doc.Total,
		CreadoPor: pgtype.Int8{Int64: d.CreadoPor, Valid: true},
	})
	return err
}

// cuentasDeFactura: las cuentas por cobrar abiertas de lo que la factura vendió
// (los subpedidos a crédito, o la factura directa a crédito).
func cuentasDeFactura(ctx context.Context, q *db.Queries, factura int64) ([]db.CuentaParaNotaRow, error) {
	var res []db.CuentaParaNotaRow
	subs, err := q.SubpedidosDeDocumento(ctx, factura)
	if err != nil {
		return nil, err
	}
	buscar := []db.CuentaParaNotaParams{{DocumentoID: pgtype.Int8{Int64: factura, Valid: true}}}
	for _, sp := range subs {
		buscar = append(buscar, db.CuentaParaNotaParams{SubpedidoID: pgtype.Int8{Int64: sp.SubpedidoID, Valid: true}})
	}
	for _, b := range buscar {
		c, err := q.CuentaParaNota(ctx, b)
		if database.NoEncontrado(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		res = append(res, c)
	}
	return res, nil
}

func (s *Service) efectosNotaCredito(ctx context.Context, q *db.Queries, d db.DocumentoParaEnviarRow, numero string) error {
	f, err := q.ObtenerDocumento(ctx, d.FacturaID.Int64)
	if err != nil {
		return err
	}
	usuario := pgtype.Int8{Int64: d.CreadoPor, Valid: true}
	// Mostrador: el stock y el dinero ya los movió la devolución del mostrador; la
	// nota cubre lo fiscal y quita el aviso (D8).
	if f.Origen.String == "mostrador" {
		devs, err := q.DevolucionesSinNota(ctx, d.FacturaID)
		if err != nil {
			return err
		}
		ids := make([]int64, len(devs))
		for i, dv := range devs {
			ids[i] = dv.ID
		}
		if len(ids) == 0 {
			return nil
		}
		return q.CubrirDevolucionesConNota(ctx, db.CubrirDevolucionesConNotaParams{NotaID: pgtype.Int8{Int64: d.ID, Valid: true}, Ids: ids})
	}
	if d.Concepto.Int16 == NCDevolucionParcial || d.Concepto.Int16 == NCAnulacion {
		if err := devolverStockYBono(ctx, q, d, numero); err != nil {
			return err
		}
	}
	// La cartera baja; lo que sobre (o todo, si era de contado) queda como saldo a favor.
	restante := d.Total
	cuentas, err := cuentasDeFactura(ctx, q, f.ID)
	if err != nil {
		return err
	}
	for _, c := range cuentas {
		if restante == 0 || c.Saldo <= 0 {
			continue
		}
		aplica := min(restante, c.Saldo)
		if err := q.CrearMovimientoCarteraNota(ctx, db.CrearMovimientoCarteraNotaParams{
			CuentaID: c.ID, Tipo: "nota_credito", Monto: -aplica, DocumentoID: pgtype.Int8{Int64: d.ID, Valid: true}, CreadoPor: usuario,
		}); err != nil {
			return err
		}
		restante -= aplica
	}
	if restante > 0 {
		return q.CrearSaldoFavorNota(ctx, db.CrearSaldoFavorNotaParams{
			ProveedorID: d.ProveedorID, SucursalID: d.SucursalID, ClienteID: d.ClienteID.Int64, Monto: restante,
			DocumentoID: pgtype.Int8{Int64: d.ID, Valid: true}, Nota: texto("Nota crédito " + numero), CreadoPor: usuario,
		})
	}
	return nil
}

// devolverStockYBono: lo devuelto vuelve al inventario, y el bono ganado con
// eso se descuenta de la billetera hasta donde alcance (si ya lo gastó, se deja así).
func devolverStockYBono(ctx context.Context, q *db.Queries, d db.DocumentoParaEnviarRow, numero string) error {
	lineas, err := q.LineasDocumento(ctx, d.ID)
	if err != nil {
		return err
	}
	factura, err := q.LineasDocumento(ctx, d.FacturaID.Int64)
	if err != nil {
		return err
	}
	deFactura := map[int64]db.LineasDocumentoRow{}
	for _, l := range factura {
		deFactura[l.ID] = l
	}
	baseDevuelta := map[int64]int64{} // por subpedido
	subpedidos := map[int64]db.SubpedidoDeDetalleRow{}
	for _, l := range lineas {
		if l.ProductoID.Valid {
			if err := moverStock(ctx, q, l.ProductoID.Int64, l.Cantidad, db.MotivoMovimientoStockDevolucion, d.CreadoPor,
				fmt.Sprintf("Nota crédito %s: volvieron %d al inventario", numero, l.Cantidad)); err != nil {
				return err
			}
		}
		if fl, ok := deFactura[l.DetalleFacturaID.Int64]; ok && fl.DetallePedidoID.Valid {
			sp, err := q.SubpedidoDeDetalle(ctx, fl.DetallePedidoID.Int64)
			if err != nil {
				return err
			}
			subpedidos[sp.ID] = sp
			baseDevuelta[sp.ID] += l.Base
		}
	}
	for subID, base := range baseDevuelta {
		sp := subpedidos[subID]
		if sp.BonoGanado <= 0 {
			continue
		}
		total, err := q.BaseSubpedido(ctx, subID)
		if err != nil || total <= 0 {
			return err
		}
		quitar := min(sp.BonoGanado*base/total, sp.BonoGanado)
		lotes, err := q.LotesDeSubpedido(ctx, pgtype.Int8{Int64: subID, Valid: true})
		if err != nil {
			return err
		}
		quitado := int64(0)
		for _, lote := range lotes {
			if quitado == quitar {
				break
			}
			m := min(quitar-quitado, lote.MontoDisponible)
			if err := q.ReducirLote(ctx, db.ReducirLoteParams{ID: lote.ID, Monto: m}); err != nil {
				return err
			}
			if err := q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
				ProveedorID: sp.ProveedorID, SucursalID: sp.SucursalID, ClienteID: sp.ClienteID,
				Tipo: db.TipoMovimientoBilleteraReversionDevolucion, Monto: -m, BonoID: pgtype.Int8{Int64: lote.ID, Valid: true},
				PedidoProveedorID: pgtype.Int8{Int64: subID, Valid: true}, UsuarioID: pgtype.Int8{Int64: d.CreadoPor, Valid: true},
				Nota: texto("Devolución en la nota crédito " + numero),
			}); err != nil {
				return err
			}
			quitado += m
		}
	}
	return nil
}

// efectosNotaDebito: siempre cuenta por cobrar (D12). Sube la de la venta; si
// no hay (contado), nace una de la nota.
func efectosNotaDebito(ctx context.Context, q *db.Queries, d db.DocumentoParaEnviarRow, numero string) error {
	cuentas, err := cuentasDeFactura(ctx, q, d.FacturaID.Int64)
	if err != nil {
		return err
	}
	if len(cuentas) > 0 {
		return q.CrearMovimientoCarteraNota(ctx, db.CrearMovimientoCarteraNotaParams{
			CuentaID: cuentas[0].ID, Tipo: "nota_debito", Monto: d.Total, DocumentoID: pgtype.Int8{Int64: d.ID, Valid: true},
			CreadoPor: pgtype.Int8{Int64: d.CreadoPor, Valid: true},
		})
	}
	return crearCuenta(ctx, q, d, "nota_debito", numero)
}
