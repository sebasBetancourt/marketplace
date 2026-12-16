package bonos

// Billetera: cálculo del bono, uso del saldo, devolución y abono (docs/bonos.md).
//
// Las funciones que reciben *db.Queries corren dentro de la transacción de
// quien las llama (el módulo pedidos), para que el pedido y la billetera
// cambien juntos o no cambien.

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

// diasExtraLiberado: un bono que vuelve a la billetera ya vencido recibe estos
// días más (lo aplica la consulta ReintegrarLote).
const diasExtraLiberado = 7

// SaldoInsuficienteError: la ferretería pidió usar más saldo del que tiene.
type SaldoInsuficienteError struct {
	Proveedor  string
	Disponible int64
}

func (e *SaldoInsuficienteError) Error() string {
	return fmt.Sprintf("Tu saldo en bonos con %s es %s", e.Proveedor, Pesos(e.Disponible))
}

// Pesos: 1234567 → "$ 1.234.567".
func Pesos(v int64) string {
	signo := ""
	if v < 0 {
		signo, v = "-", -v
	}
	s := fmt.Sprintf("%d", v)
	out := make([]byte, 0, len(s)+len(s)/3)
	for i := range len(s) {
		if i > 0 && (len(s)-i)%3 == 0 {
			out = append(out, '.')
		}
		out = append(out, s[i])
	}
	return signo + "$ " + string(out)
}

var ErrMontoInvalido = errors.New("el monto a usar no es válido")

// ---------------------------------------------------------------------------
// Qué regla aplica a cada línea
// ---------------------------------------------------------------------------

// Linea es un producto de un pedido o del carrito.
type Linea struct {
	ProductoID  int64
	CategoriaID *int64
	PadreID     *int64 // categoría principal, si la del producto es subcategoría
	Cantidad    int32
}

// ReglaVigente es lo que se necesita de una regla para calcular el bono.
type ReglaVigente struct {
	ID             int64
	Alcance        db.AlcanceBono
	ProductoID     *int64
	CategoriaID    *int64
	CantidadMinima int32
	PorcentajeBP   int32
	VenceDias      *int32
	VigenteHasta   *time.Time
}

// Resultado por línea: la regla que aplica con la cantidad actual y, si no
// alcanza ninguna, la más cercana (para avisar "lleva N más").
type Resultado struct {
	Aplicada  *ReglaVigente
	Siguiente *ReglaVigente
}

func especificidad(a db.AlcanceBono) int {
	switch a {
	case db.AlcanceBonoProducto:
		return 3
	case db.AlcanceBonoCategoria:
		return 2
	default:
		return 1
	}
}

func cubre(r ReglaVigente, l Linea) bool {
	switch r.Alcance {
	case db.AlcanceBonoProducto:
		return r.ProductoID != nil && *r.ProductoID == l.ProductoID
	case db.AlcanceBonoCategoria:
		if r.CategoriaID == nil {
			return false
		}
		// Una categoría principal incluye sus subcategorías.
		return (l.CategoriaID != nil && *l.CategoriaID == *r.CategoriaID) ||
			(l.PadreID != nil && *l.PadreID == *r.CategoriaID)
	default:
		return true
	}
}

// mejor: la más específica; empatadas, la de mayor porcentaje; luego la de menor id (estable).
func mejor(a, b *ReglaVigente) bool {
	if especificidad(a.Alcance) != especificidad(b.Alcance) {
		return especificidad(a.Alcance) > especificidad(b.Alcance)
	}
	if a.PorcentajeBP != b.PorcentajeBP {
		return a.PorcentajeBP > b.PorcentajeBP
	}
	return a.ID < b.ID
}

// ElegirReglas decide la regla de cada línea. Entre las reglas cuyo mínimo se
// cumple gana la más específica; no se suman. Si ninguna se cumple, Siguiente
// es la de menor cantidad mínima (y, empatadas, la mejor).
func ElegirReglas(lineas []Linea, reglas []ReglaVigente) []Resultado {
	res := make([]Resultado, len(lineas))
	for i, l := range lineas {
		for j := range reglas {
			r := &reglas[j]
			if !cubre(*r, l) {
				continue
			}
			if l.Cantidad >= r.CantidadMinima {
				if res[i].Aplicada == nil || mejor(r, res[i].Aplicada) {
					res[i].Aplicada = r
				}
				continue
			}
			s := res[i].Siguiente
			if s == nil || r.CantidadMinima < s.CantidadMinima || (r.CantidadMinima == s.CantidadMinima && mejor(r, s)) {
				res[i].Siguiente = r
			}
		}
		if res[i].Aplicada != nil {
			res[i].Siguiente = nil
		}
	}
	return res
}

// Escalon: "desde N unidades, X % en bono".
type Escalon struct {
	CantidadMinima int32  `json:"cantidad_minima"`
	PorcentajeBP   int32  `json:"porcentaje_bp"`
	VenceDias      *int32 `json:"vence_dias"`
}

// Escalones resume las reglas de un producto como una escalera de cantidades:
// para cada mínimo posible, qué porcentaje ganaría con ElegirReglas. Así la
// tienda solo busca el último escalón alcanzado y el siguiente, sin repetir
// la lógica de precedencia.
func Escalones(l Linea, reglas []ReglaVigente) []Escalon {
	var minimos []int32
	for _, r := range reglas {
		if cubre(r, l) && !slices.Contains(minimos, r.CantidadMinima) {
			minimos = append(minimos, r.CantidadMinima)
		}
	}
	slices.Sort(minimos)
	res := []Escalon{}
	for _, m := range minimos {
		l.Cantidad = m
		a := ElegirReglas([]Linea{l}, reglas)[0].Aplicada
		if a == nil {
			continue
		}
		if n := len(res); n > 0 && res[n-1].PorcentajeBP == a.PorcentajeBP && ptrIgual(res[n-1].VenceDias, a.VenceDias) {
			continue // mismo beneficio que el escalón anterior
		}
		res = append(res, Escalon{CantidadMinima: m, PorcentajeBP: a.PorcentajeBP, VenceDias: a.VenceDias})
	}
	return res
}

func ptrIgual(a, b *int32) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

// ReglasEn trae las reglas de una sucursal que daban bono en una fecha (en Colombia).
func ReglasEn(ctx context.Context, q *db.Queries, sucursalID int64, en time.Time) ([]ReglaVigente, error) {
	filas, err := q.ReglasVigentesEn(ctx, db.ReglasVigentesEnParams{
		SucursalID: sucursalID, Fecha: pgtype.Date{Time: fechaColombia(en), Valid: true},
	})
	if err != nil {
		return nil, err
	}
	res := make([]ReglaVigente, len(filas))
	for i, f := range filas {
		res[i] = ReglaVigente{
			ID: f.ID, Alcance: f.Alcance, ProductoID: ptrInt8(f.ProductoID), CategoriaID: ptrInt8(f.CategoriaID),
			CantidadMinima: f.CantidadMinima, PorcentajeBP: f.PorcentajeBp,
		}
		if f.VenceDias.Valid {
			v := f.VenceDias.Int32
			res[i].VenceDias = &v
		}
		if f.VigenteHasta.Valid {
			h := f.VigenteHasta.Time
			res[i].VigenteHasta = &h
		}
	}
	return res, nil
}

func fechaColombia(t time.Time) time.Time {
	zona, err := time.LoadLocation("America/Bogota")
	if err != nil {
		zona = time.FixedZone("COT", -5*3600)
	}
	y, m, d := t.In(zona).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// BonoDeLinea: valor sin IVA × porcentaje, redondeado hacia abajo al peso.
func BonoDeLinea(precio int64, cantidad int32, bp int32) int64 {
	return precio * int64(cantidad) * int64(bp) / 10000
}

// ---------------------------------------------------------------------------
// Bono ganado al entregar
// ---------------------------------------------------------------------------

// LineaGanada es una línea con su regla congelada y su valor sin IVA.
type LineaGanada struct {
	ReglaID int64
	BP      int32
	Precio  int64
	Cant    int32
}

// CalcularGanado reparte el descuento por bono usado (aplicado) entre todas las
// líneas del subpedido y calcula el bono de las que tienen regla. Devuelve el
// bono por regla. El descuento no genera bono.
func CalcularGanado(lineas []LineaGanada, totalSubpedido, aplicado int64) map[int64]int64 {
	res := map[int64]int64{}
	if totalSubpedido <= 0 {
		return res
	}
	if aplicado > totalSubpedido {
		aplicado = totalSubpedido
	}
	for _, l := range lineas {
		base := l.Precio * int64(l.Cant)
		neto := base * (totalSubpedido - aplicado) / totalSubpedido
		if b := neto * int64(l.BP) / 10000; b > 0 {
			res[l.ReglaID] += b
		}
	}
	return res
}

// Abonar crea el bono ganado (un lote por regla) y lo registra en el historial.
// Billetera: la de una ferretería con una sucursal. Se guarda también la cuenta.
type Billetera struct {
	ProveedorID int64
	SucursalID  int64
}

func Abonar(ctx context.Context, q *db.Queries, bil Billetera, clienteID, subpedidoID, reglaID, monto int64,
	venceDias *int32, usuarioID *int64) error {
	if monto <= 0 {
		return nil
	}
	vence := pgtype.Timestamptz{}
	if venceDias != nil {
		vence = pgtype.Timestamptz{Time: time.Now().Add(time.Duration(*venceDias) * 24 * time.Hour), Valid: true}
	}
	bonoID, err := q.CrearBono(ctx, db.CrearBonoParams{
		ProveedorID: bil.ProveedorID, SucursalID: bil.SucursalID, ClienteID: clienteID, Monto: monto, VenceEn: vence,
		PedidoProveedorID: pgtype.Int8{Int64: subpedidoID, Valid: true}, ReglaBonoID: pgtype.Int8{Int64: reglaID, Valid: true},
	})
	if err != nil {
		return err
	}
	return q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
		ProveedorID: bil.ProveedorID, SucursalID: bil.SucursalID, ClienteID: clienteID, Tipo: db.TipoMovimientoBilleteraAbono, Monto: monto,
		BonoID: pgtype.Int8{Int64: bonoID, Valid: true}, PedidoProveedorID: pgtype.Int8{Int64: subpedidoID, Valid: true},
		UsuarioID: opcional(usuarioID),
	})
}

// ---------------------------------------------------------------------------
// Usar y devolver saldo
// ---------------------------------------------------------------------------

// Usar descuenta monto de la billetera (primero lo que vence antes) y lo deja
// ligado al subpedido. Si no alcanza, no cambia nada y devuelve SaldoInsuficienteError.
// tipo es TipoMovimientoBilleteraUso (pedido) o TipoMovimientoBilleteraAjuste (ajuste manual negativo).
func Usar(ctx context.Context, q *db.Queries, bil Billetera, clienteID int64, subpedidoID *int64, monto int64,
	tipo db.TipoMovimientoBilletera, usuarioID *int64, nota, nombreProveedor string) error {
	if monto <= 0 {
		return ErrMontoInvalido
	}
	lotes, err := q.LotesParaUsar(ctx, db.LotesParaUsarParams{SucursalID: bil.SucursalID, ClienteID: clienteID})
	if err != nil {
		return err
	}
	var disponible int64
	for _, l := range lotes {
		disponible += l.MontoDisponible
	}
	if disponible < monto {
		return &SaldoInsuficienteError{Proveedor: nombreProveedor, Disponible: disponible}
	}
	falta := monto
	for _, l := range lotes {
		if falta == 0 {
			break
		}
		usar := min(falta, l.MontoDisponible)
		if err := q.DescontarLote(ctx, db.DescontarLoteParams{ID: l.ID, Monto: usar}); err != nil {
			return err
		}
		if subpedidoID != nil {
			if err := q.RegistrarUsoBono(ctx, db.RegistrarUsoBonoParams{
				PedidoProveedorID: *subpedidoID, BonoID: l.ID, Monto: usar,
			}); err != nil {
				return err
			}
		}
		falta -= usar
	}
	return q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
		ProveedorID: bil.ProveedorID, SucursalID: bil.SucursalID, ClienteID: clienteID, Tipo: tipo, Monto: -monto,
		PedidoProveedorID: opcional(subpedidoID), UsuarioID: opcional(usuarioID), Nota: texto(nota),
	})
}

// Devolver reintegra a la billetera hasta monto de lo usado en el subpedido
// (cancelado, rechazado o sobrante al confirmar). Devuelve primero a los lotes
// que vencen más tarde.
func Devolver(ctx context.Context, q *db.Queries, bil Billetera, clienteID, subpedidoID, monto int64,
	usuarioID *int64, nota string) error {
	if monto <= 0 {
		return nil
	}
	usos, err := q.UsosPendientes(ctx, subpedidoID)
	if err != nil {
		return err
	}
	falta := monto
	for _, u := range usos {
		if falta == 0 {
			break
		}
		r := min(falta, u.Pendiente)
		// Si el lote venció y aún no pasó la tarea diaria, primero se registra
		// lo vencido: los 7 días extra son solo para lo que se devuelve.
		if err := VencerLote(ctx, q, u.BonoID); err != nil {
			return err
		}
		if err := q.MarcarUsoDevuelto(ctx, db.MarcarUsoDevueltoParams{ID: u.ID, Monto: r}); err != nil {
			return err
		}
		if err := q.ReintegrarLote(ctx, db.ReintegrarLoteParams{ID: u.BonoID, Monto: r}); err != nil {
			return err
		}
		falta -= r
	}
	devuelto := monto - falta
	if devuelto == 0 {
		return nil
	}
	return q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
		ProveedorID: bil.ProveedorID, SucursalID: bil.SucursalID, ClienteID: clienteID, Tipo: db.TipoMovimientoBilleteraDevolucion, Monto: devuelto,
		PedidoProveedorID: pgtype.Int8{Int64: subpedidoID, Valid: true}, UsuarioID: opcional(usuarioID), Nota: texto(nota),
	})
}

// AjustePositivo suma saldo a mano (sin regla ni pedido). No vence.
func AjustePositivo(ctx context.Context, q *db.Queries, bil Billetera, clienteID, monto int64, usuarioID int64, nota string) error {
	bonoID, err := q.CrearBono(ctx, db.CrearBonoParams{
		ProveedorID: bil.ProveedorID, SucursalID: bil.SucursalID, ClienteID: clienteID, Monto: monto,
	})
	if err != nil {
		return err
	}
	return q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
		ProveedorID: bil.ProveedorID, SucursalID: bil.SucursalID, ClienteID: clienteID, Tipo: db.TipoMovimientoBilleteraAjuste, Monto: monto,
		BonoID: pgtype.Int8{Int64: bonoID, Valid: true}, UsuarioID: pgtype.Int8{Int64: usuarioID, Valid: true}, Nota: texto(nota),
	})
}

func opcional(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}
