package facturacion

// Nota de ajuste al documento soporte (fase 8, D5). A diferencia de las notas
// crédito, lo que mueve se aplica al crearla, como la compra (D3): la
// mercancía devuelta sale del inventario (con 422 si ya no está) y lo que
// devuelve el vendedor entra a la caja. Si la nota se rechaza y se descarta,
// se revierte.

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion/factus"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// Conceptos de la nota de ajuste (DIAN, anexo del documento soporte).
const (
	NADevolucionParcial = 1
	NAAnulacion         = 2
	NARebaja            = 3
	NAAjustePrecio      = 4
	NAOtros             = 5
)

type Reintegro struct {
	Medio            string `json:"medio"`
	CuentaBancariaID *int64 `json:"cuenta_bancaria_id"`
}

type NuevaNotaAjuste struct {
	Concepto int         `json:"concepto"`
	Lineas   []LineaNota `json:"lineas"`
	Motivo   string      `json:"motivo"`
	// Cómo devolvió el dinero el vendedor; sin él, no devolvió nada (queda a favor con él).
	Reintegro *Reintegro `json:"reintegro"`
}

func (s *Service) NotaAjuste(ctx context.Context, actor auth.Sesion, soporteID int64, in NuevaNotaAjuste, m auth.Meta) (Documento, error) {
	motivo, err := validacion.Texto("motivo", in.Motivo, maxObservacion, true)
	if err != nil {
		return Documento{}, validacion.Nuevo("motivo", "Escribe el motivo de la nota")
	}
	if in.Concepto < NADevolucionParcial || in.Concepto > NAOtros {
		return Documento{}, validacion.Nuevo("concepto", "Elige el concepto: devolución, anulación, rebaja, ajuste de precio u otros")
	}
	if r := in.Reintegro; r != nil {
		switch {
		case r.Medio == caja.Efectivo && r.CuentaBancariaID != nil:
			return Documento{}, validacion.Nuevo("reintegro", "En efectivo no lleva cuenta bancaria")
		case r.Medio == caja.Transferencia && r.CuentaBancariaID == nil:
			return Documento{}, validacion.Nuevo("reintegro", "Elige la cuenta a la que entró el reintegro")
		case r.Medio != caja.Efectivo && r.Medio != caja.Transferencia:
			return Documento{}, validacion.Nuevo("reintegro", "Elige efectivo o transferencia")
		}
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		ds, err := s.documentoDeCuenta(ctx, q, actor, soporteID)
		if err != nil {
			return err
		}
		if ds.Tipo != factus.DocumentoSoporte || ds.Estado != "validada" {
			return validacion.Nuevo("documento", "La nota de ajuste se hace sobre un documento soporte validado")
		}
		e, err := emisor(ctx, q, ds.SucursalID, factus.NotaAjuste)
		if err != nil {
			return err
		}
		var rets []Retencion
		_ = json.Unmarshal(ds.Retenciones, &rets)
		filas, err := q.LineasDocumento(ctx, ds.ID)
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
				Unidad: l.UnidadDian, Cantidad: cant, Precio: l.Precio, IvaPct: l.IvaPct}
			n.calcular()
			lineas = append(lineas, n)
		}
		switch in.Concepto {
		case NAAnulacion:
			for _, l := range filas {
				if quedan := l.Cantidad - l.Devuelto; quedan > 0 {
					devolver(l, quedan)
				}
			}
		case NADevolucionParcial:
			vistas := map[int64]bool{}
			for _, ln := range in.Lineas {
				l, ok := porID[ln.DetalleID]
				if !ok || vistas[ln.DetalleID] {
					return validacion.Nuevo("lineas", "Una de las líneas no es de este documento soporte")
				}
				vistas[ln.DetalleID] = true
				if ln.Cantidad <= 0 || ln.Cantidad > l.Cantidad-l.Devuelto {
					return validacion.Nuevof("lineas", "%s: se pueden devolver hasta %d", l.Nombre, max(l.Cantidad-l.Devuelto, 0))
				}
				devolver(l, ln.Cantidad)
			}
		default: // rebaja, ajuste de precio u otros: un valor sin IVA por línea
			prefijo := map[int]string{NARebaja: "Rebaja", NAAjustePrecio: "Ajuste de precio", NAOtros: "Ajuste"}[in.Concepto]
			for _, ln := range in.Lineas {
				l, ok := porID[ln.DetalleID]
				if !ok {
					return validacion.Nuevo("lineas", "Una de las líneas no es de este documento soporte")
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
			return validacion.Nuevo("lineas", "No hay nada que ajustar en este documento soporte")
		}
		for i := range lineas {
			lineas[i].retener(rets)
		}
		tercero := ClienteFactura{}
		_ = json.Unmarshal(ds.Cliente, &tercero)
		t := sumar(lineas)
		medio := caja.Efectivo
		if in.Reintegro != nil {
			medio = in.Reintegro.Medio
		}
		if id, _, err = crearDoc(ctx, q, nuevoDoc{
			ProveedorID: ds.ProveedorID, SucursalID: ds.SucursalID, Emisor: e, Tipo: factus.NotaAjuste, FacturaID: &ds.ID,
			Concepto: int16(in.Concepto), Cliente: tercero, FormaPago: "contado", Pagos: []pagoDoc{{Medio: medio, Valor: t.Total}},
			Observacion: motivo, Lineas: lineas, UsuarioID: actor.UsuarioID,
			TerceroID: ptrInt8(ds.TerceroID), CompraID: ptrInt8(ds.CompraID), Retenciones: rets,
		}); err != nil {
			return err
		}
		// La mercancía devuelta sale del inventario, si todavía está.
		if in.Concepto == NADevolucionParcial || in.Concepto == NAAnulacion {
			for _, l := range lineas {
				if l.ProductoID == nil {
					continue
				}
				hay, err := q.StockDeProducto(ctx, *l.ProductoID)
				if err != nil {
					return err
				}
				if hay < l.Cantidad {
					return validacion.Nuevof("lineas", "%s: solo hay %d en el inventario", l.Nombre, max(hay, 0))
				}
				if err := moverStockCompra(ctx, q, *l.ProductoID, -l.Cantidad, db.MotivoMovimientoStockDevolucionProveedor,
					actor.UsuarioID, ds.CompraID, fmt.Sprintf("Devuelto al vendedor (nota de ajuste %d)", id)); err != nil {
					return err
				}
			}
		}
		if in.Reintegro != nil {
			if _, err := caja.Registrar(ctx, q, caja.Movimiento{
				ProveedorID: ds.ProveedorID, SucursalID: ds.SucursalID, Medio: in.Reintegro.Medio,
				CuentaBancariaID: in.Reintegro.CuentaBancariaID, Valor: t.Total - t.Retenciones, Origen: caja.OrigenReintegroCompra,
				Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID, DocumentoID: &id, CompraID: ptrInt8(ds.CompraID),
			}); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor.UsuarioID, ds.ProveedorID, auditoria.DocumentoEmitido, "documento_electronico", id, m, map[string]any{
			"tipo": factus.NotaAjuste, "documento_soporte": ds.Numero.String, "concepto": in.Concepto, "total": t.Total,
		})
		return nil
	})
	if err != nil {
		return Documento{}, err
	}
	s.Enviar(ctx, id)
	return s.Obtener(ctx, actor, id)
}

func moverStockCompra(ctx context.Context, q *db.Queries, producto int64, cantidad int32, motivo db.MotivoMovimientoStock,
	usuario int64, compra pgtype.Int8, nota string) error {
	quedan, err := q.MoverStockDocumento(ctx, db.MoverStockDocumentoParams{ID: producto, Cantidad: cantidad})
	if err != nil {
		return err
	}
	return q.CrearMovimientoStockCompra(ctx, db.CrearMovimientoStockCompraParams{
		ProductoID: producto, Cantidad: cantidad, Motivo: motivo, UsuarioID: usuario, Nota: texto(nota),
		StockResultante: quedan, CompraID: compra,
	})
}

// revertirNotaAjuste: una nota descartada nunca llegó a la DIAN. La mercancía
// vuelve al inventario y el reintegro sale de la caja.
func revertirNotaAjuste(ctx context.Context, q *db.Queries, usuario int64, d db.ObtenerDocumentoRow) error {
	if d.Concepto.Int16 == NADevolucionParcial || d.Concepto.Int16 == NAAnulacion {
		lineas, err := q.LineasDocumento(ctx, d.ID)
		if err != nil {
			return err
		}
		for _, l := range lineas {
			if !l.ProductoID.Valid {
				continue
			}
			if _, err := q.StockDeProducto(ctx, l.ProductoID.Int64); err != nil {
				return err
			}
			if err := moverStockCompra(ctx, q, l.ProductoID.Int64, l.Cantidad, db.MotivoMovimientoStockReversionCompra, usuario,
				d.CompraID, fmt.Sprintf("Nota de ajuste %d descartada", d.ID)); err != nil {
				return err
			}
		}
	}
	reintegros, err := q.ReintegrosDeDocumento(ctx, pgtype.Int8{Int64: d.ID, Valid: true})
	if err != nil {
		return err
	}
	for _, r := range reintegros {
		if _, err := caja.Registrar(ctx, q, caja.Movimiento{
			ProveedorID: d.ProveedorID, SucursalID: d.SucursalID, Medio: r.Medio, CuentaBancariaID: ptrInt8(r.CuentaBancariaID),
			Valor: -r.Valor, Origen: caja.OrigenAnulacionReintegroCompra, Fecha: fecha.Hoy(), UsuarioID: usuario,
			DocumentoID: &d.ID, CompraID: ptrInt8(d.CompraID),
		}); err != nil {
			return err
		}
	}
	return nil
}
