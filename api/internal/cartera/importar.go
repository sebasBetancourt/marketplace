package cartera

// Cartera inicial (docs/plan-fase3-cartera.md, sección 5): las facturas
// pendientes y los saldos a favor de Siscontri a la fecha de corte, con
// plantilla propia mientras no haya un archivo exportado.
//
// La ferretería debe existir y ser cliente de la sucursal (se importan antes
// los clientes). Una factura ya importada (mismo número en la sucursal) o un
// saldo a favor inicial repetido se omiten: el mismo archivo se puede subir dos
// veces. La vista previa corre lo mismo en una transacción que se deshace.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/csvx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const maxFilasCartera = 5000

// ColumnasCartera: la plantilla.
var ColumnasCartera = []string{"tipo", "documento", "telefono", "numero_factura", "fecha", "vence_en", "saldo"}

type FilaImportacionCartera struct {
	Fila          int     `json:"fila"`
	Tipo          string  `json:"tipo"` // factura | saldo_a_favor
	Cliente       *string `json:"cliente"`
	NumeroFactura *string `json:"numero_factura"`
	Saldo         int64   `json:"saldo"`
	VenceEn       *string `json:"vence_en"` // AAAA-MM-DD
	Accion        string  `json:"accion"`   // crear | omitir | error
	Aviso         *string `json:"aviso"`
	Error         *string `json:"error"`
}

type VistaImportacionCartera struct {
	Filas   []FilaImportacionCartera `json:"filas"`
	Resumen struct {
		Facturas      int   `json:"facturas"`
		TotalFacturas int64 `json:"total_facturas"`
		SaldosFavor   int   `json:"saldos_favor"`
		TotalFavor    int64 `json:"total_favor"`
		Omitidas      int   `json:"omitidas"`
		Errores       int   `json:"errores"`
	} `json:"resumen"`
	Aplicada bool `json:"aplicada"`
}

var errVistaPrevia = errors.New("vista previa")

// leerFechaCSV: AAAA-MM-DD o DD/MM/AAAA.
func leerFechaCSV(campo, v string) (time.Time, error) {
	v = strings.TrimSpace(v)
	for _, formato := range []string{time.DateOnly, "02/01/2006", "2/1/2006"} {
		if f, err := time.Parse(formato, v); err == nil {
			return f, nil
		}
	}
	return time.Time{}, validacion.Nuevof(campo, "Fecha inválida: %q (usa AAAA-MM-DD o DD/MM/AAAA)", v)
}

// leerMonto: "$ 1.250.000", "1250000" o "1,250,000" (pesos enteros).
func leerMonto(v string) (int64, error) {
	limpio := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		if r == '$' || r == '.' || r == ',' || r == ' ' {
			return -1
		}
		return 'x'
	}, v)
	n, err := strconv.ParseInt(limpio, 10, 64)
	if err != nil || n <= 0 || n > valorMaximo {
		return 0, validacion.Nuevof("saldo", "Saldo inválido: %q", v)
	}
	return n, nil
}

func (s *Service) ImportarCartera(ctx context.Context, actor auth.Sesion, sucursalID *int64, r io.Reader, aplicar bool, m auth.Meta) (VistaImportacionCartera, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return VistaImportacionCartera{}, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return VistaImportacionCartera{}, err
	}
	t, err := csvx.Leer(r, maxFilasCartera)
	if err != nil {
		return VistaImportacionCartera{}, err
	}
	if !t.Tiene("tipo") || !t.Tiene("saldo") || (!t.Tiene("documento") && !t.Tiene("telefono")) {
		return VistaImportacionCartera{}, validacion.Nuevo("csv", "Faltan columnas: tipo, saldo y documento o telefono. Descarga la plantilla.")
	}
	corte, err := s.q.FechaCorteCartera(ctx, suc)
	if err != nil {
		return VistaImportacionCartera{}, err
	}
	hoy := Hoy()
	vista := VistaImportacionCartera{Filas: []FilaImportacionCartera{}}

	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		vistas := map[string]int{} // número de factura → fila (repetidas en el archivo)
		for n, rec := range t.Filas {
			if vaciaCSV(rec) {
				continue
			}
			f := FilaImportacionCartera{Fila: n + 2, Tipo: strings.ToLower(strings.ReplaceAll(t.Campo(rec, "tipo"), " ", "_"))}
			err := s.filaCartera(ctx, q, actor, prov, suc, corte, hoy, t, rec, &f, vistas)
			if err != nil {
				v, ok := validacion.Como(err)
				if !ok {
					return err
				}
				msg := v.Mensaje
				f.Accion, f.Error = "error", &msg
			}
			switch f.Accion {
			case "crear":
				if f.Tipo == "factura" {
					vista.Resumen.Facturas++
					vista.Resumen.TotalFacturas += f.Saldo
				} else {
					vista.Resumen.SaldosFavor++
					vista.Resumen.TotalFavor += f.Saldo
				}
			case "omitir":
				vista.Resumen.Omitidas++
			default:
				vista.Resumen.Errores++
			}
			vista.Filas = append(vista.Filas, f)
		}
		if len(vista.Filas) == 0 {
			return validacion.Nuevo("csv", "El CSV no tiene filas")
		}
		if !aplicar || vista.Resumen.Errores > 0 {
			return errVistaPrevia
		}
		s.evento(ctx, q, actor, auditoria.CarteraImportada, "sucursal", suc, m, map[string]any{
			"facturas": vista.Resumen.Facturas, "total_facturas": vista.Resumen.TotalFacturas,
			"saldos_favor": vista.Resumen.SaldosFavor, "total_favor": vista.Resumen.TotalFavor,
		})
		return nil
	})
	switch {
	case errors.Is(err, errVistaPrevia):
		if aplicar {
			return vista, validacion.Nuevo("csv", "Hay filas con error; no se aplicó nada. Corrígelas y vuelve a subir el archivo.")
		}
		return vista, nil
	case err != nil:
		return VistaImportacionCartera{}, err
	}
	vista.Aplicada = true
	return vista, nil
}

func vaciaCSV(rec []string) bool {
	for _, c := range rec {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

func (s *Service) filaCartera(ctx context.Context, q *db.Queries, actor auth.Sesion, prov, suc int64, corte pgtype.Date,
	hoy time.Time, t *csvx.Tabla, rec []string, f *FilaImportacionCartera, vistas map[string]int) error {
	campo := func(c string) string { return t.Campo(rec, c) }
	if f.Tipo != "factura" && f.Tipo != "saldo_a_favor" {
		return validacion.Nuevo("tipo", "tipo debe ser factura o saldo_a_favor")
	}
	saldo, err := leerMonto(campo("saldo"))
	if err != nil {
		return err
	}
	f.Saldo = saldo

	// La ferretería: por documento y, si no, por teléfono. Debe ser cliente de la sucursal.
	clienteID := int64(0)
	if doc := strings.TrimLeft(strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' || r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' {
			return r
		}
		if r == '-' {
			return '|'
		}
		return -1
	}, campo("documento")), "0"); doc != "" {
		numero, _, _ := strings.Cut(doc, "|") // sin el DV
		id, err := q.ClientePorNumeroDocumento(ctx, pgtype.Text{String: strings.ToUpper(numero), Valid: true})
		if err != nil && !database.NoEncontrado(err) {
			return err
		}
		clienteID = id
	}
	if clienteID == 0 && campo("telefono") != "" {
		tel, err := s.telefono(campo("telefono"))
		if err != nil {
			return validacion.Nuevof("telefono", "Teléfono inválido: %s", campo("telefono"))
		}
		id, err := q.ClientePorTelefonoCartera(ctx, tel)
		if err != nil && !database.NoEncontrado(err) {
			return err
		}
		clienteID = id
	}
	if clienteID == 0 {
		return validacion.Nuevo("documento", "No encontramos la ferretería: impórtala primero en Clientes")
	}
	if err := esCliente(ctx, q, prov, suc, clienteID); err != nil {
		if errors.Is(err, auth.ErrNoEncontrado) {
			return validacion.Nuevo("documento", "La ferretería no es cliente de esta sucursal: impórtala primero en Clientes")
		}
		return err
	}
	cl, err := q.DatosCliente(ctx, clienteID)
	if err != nil {
		return err
	}
	f.Cliente = &cl.RazonSocial
	usuario := pgtype.Int8{Int64: actor.UsuarioID, Valid: true}

	if f.Tipo == "saldo_a_favor" {
		ya, err := q.ExisteSaldoFavorInicial(ctx, db.ExisteSaldoFavorInicialParams{SucursalID: suc, ClienteID: clienteID})
		if err != nil {
			return err
		}
		if ya {
			aviso := "Ya tiene un saldo a favor inicial en esta sucursal: se omite"
			f.Accion, f.Aviso = "omitir", &aviso
			return nil
		}
		f.Accion = "crear"
		return q.CrearMovimientoSaldoFavor(ctx, db.CrearMovimientoSaldoFavorParams{
			ProveedorID: prov, SucursalID: suc, ClienteID: clienteID, Tipo: "saldo_inicial", Monto: saldo,
			Nota: texto("Saldo inicial (Siscontri)"), CreadoPor: usuario,
		})
	}

	// Factura pendiente.
	numero, err := validacion.Texto("numero_factura", campo("numero_factura"), 40, true)
	if err != nil {
		return validacion.Nuevo("numero_factura", "Falta el número de la factura")
	}
	f.NumeroFactura = &numero
	if fila, ok := vistas[numero]; ok {
		return validacion.Nuevof("numero_factura", "La factura %s ya está en la fila %d", numero, fila)
	}
	vistas[numero] = f.Fila
	fecha, err := leerFechaCSV("fecha", campo("fecha"))
	if err != nil {
		return err
	}
	vence, err := leerFechaCSV("vence_en", campo("vence_en"))
	if err != nil {
		return err
	}
	ve := vence.Format(time.DateOnly)
	f.VenceEn = &ve
	switch {
	case fecha.After(hoy):
		return validacion.Nuevo("fecha", "La fecha de la factura es futura")
	case corte.Valid && fecha.After(corte.Time):
		return validacion.Nuevof("fecha", "La factura es posterior a la fecha de corte (%s)", corte.Time.Format(time.DateOnly))
	case vence.Before(fecha):
		return validacion.Nuevo("vence_en", "Vence antes de su fecha")
	}
	ya, err := q.ExisteFacturaExterna(ctx, db.ExisteFacturaExternaParams{SucursalID: suc, NumeroExterno: pgtype.Text{String: numero, Valid: true}})
	if err != nil {
		return err
	}
	if ya {
		aviso := fmt.Sprintf("La factura %s ya se importó: se omite", numero)
		f.Accion, f.Aviso = "omitir", &aviso
		return nil
	}
	f.Accion = "crear"
	_, err = q.CrearCuentaSaldoInicial(ctx, db.CrearCuentaSaldoInicialParams{
		ProveedorID: prov, SucursalID: suc, ClienteID: clienteID, NumeroExterno: pgtype.Text{String: numero, Valid: true},
		Fecha: Fecha(fecha), VenceEn: Fecha(vence), Saldo: saldo, CreadoPor: usuario,
	})
	return err
}
