// Package informes arma los informes de la fase 9
// (docs/plan-fase8-9-compras-informes.md, D7 a D10): ventas (comercial y
// fiscal), recaudo, caja, egresos y compras, movimientos, cartera a una fecha
// de corte, IVA y documentos rechazados.
//
// Cada informe se calcula al vuelo con las consultas de db/queries/informes.sql,
// filtradas por la cuenta y las sucursales visibles de la sesión, y se
// devuelve como tablas genéricas (columnas, filas y totales): el panel las
// pinta igual y el CSV sale de lo mismo. Los documentos de prueba nunca entran.
package informes

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/pedidos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	maxDias       = 366
	porPagina     = 100
	maxFilasCSV   = 100_000
	zonaColombia  = "America/Bogota"
	sinVendedor   = "Sin vendedor"
	tituloVentas  = "Ventas"
	vistaComercio = "comercial"
	vistaFiscal   = "fiscal"
)

var (
	ErrSoloCuenta = errors.New("los informes son de cada distribuidora")
	ErrNoExiste   = errors.New("ese informe no existe")
	ErrSinPermiso = errors.New("sin permiso para los datos de este informe")
	colombia, _   = time.LoadLocation(zonaColombia)
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

// ---------------------------------------------------------------------------
// Tablas genéricas
// ---------------------------------------------------------------------------

// Tipos de columna: cómo la pinta el panel y cómo sale en el CSV.
const (
	ColTexto  = "texto"
	ColPesos  = "pesos"
	ColNumero = "numero"
	ColFecha  = "fecha"
	ColHora   = "hora"
)

type Columna struct {
	Clave  string `json:"clave"`
	Titulo string `json:"titulo"`
	Tipo   string `json:"tipo"`
}

// Fila: valores por clave de columna (string o int64; fechas como AAAA-MM-DD).
type Fila map[string]any

type Tabla struct {
	Titulo   string    `json:"titulo"`
	Columnas []Columna `json:"columnas"`
	Filas    []Fila    `json:"filas"`
	Totales  Fila      `json:"totales"` // null = sin fila de totales
	// Paginada (movimientos): el total de filas y la página.
	TotalFilas int `json:"total_filas"`
	Pagina     int `json:"pagina"`
}

type Informe struct {
	Clave    string   `json:"clave"`
	Titulo   string   `json:"titulo"`
	Desde    string   `json:"desde"`
	Hasta    string   `json:"hasta"`
	Sucursal *int64   `json:"sucursal_id"`
	Agrupar  string   `json:"agrupar"`
	Vista    string   `json:"vista"`
	Notas    []string `json:"notas"`
	Tablas   []Tabla  `json:"tablas"`
}

// Definición de cada informe: qué permisos de datos pide (alguno) y cómo se agrupa.
type definicion struct {
	clave, titulo string
	permisos      []auth.Permiso
	agrupar       []string // la primera es la de por defecto; vacío = no se agrupa
	vistas        []string
}

var definiciones = []definicion{
	{"ventas", tituloVentas, []auth.Permiso{auth.PermPedidosVer, auth.PermMostradorVer, auth.PermFacturacionVer},
		[]string{"dia", "cliente", "producto", "vendedor", "sucursal", "detalle"}, []string{vistaComercio, vistaFiscal}},
	{"recaudo", "Recaudo", []auth.Permiso{auth.PermCajaVer}, nil, nil},
	{"caja", "Caja", []auth.Permiso{auth.PermCajaVer}, nil, nil},
	{"egresos", "Egresos y compras", []auth.Permiso{auth.PermCajaVer, auth.PermComprasVer},
		[]string{"categoria", "tercero", "detalle"}, nil},
	{"movimientos", "Movimientos", []auth.Permiso{auth.PermCajaVer}, nil, nil},
	{"cartera", "Cartera", []auth.Permiso{auth.PermCarteraVer}, nil, nil},
	{"iva", "IVA", []auth.Permiso{auth.PermFacturacionVer}, nil, nil},
	{"rechazados", "Documentos rechazados", []auth.Permiso{auth.PermFacturacionVer}, nil, nil},
}

func buscar(clave string) (definicion, bool) {
	for _, d := range definiciones {
		if d.clave == clave {
			return d, true
		}
	}
	return definicion{}, false
}

func puedeAlguno(actor auth.Sesion, ps []auth.Permiso) bool {
	return slices.ContainsFunc(ps, actor.Puede)
}

// Disponible: los informes que la sesión puede ver (para la página de informes).
type Disponible struct {
	Clave   string   `json:"clave"`
	Titulo  string   `json:"titulo"`
	Agrupar []string `json:"agrupar"`
	Vistas  []string `json:"vistas"`
}

func (s *Service) Disponibles(actor auth.Sesion) []Disponible {
	res := []Disponible{}
	for _, d := range definiciones {
		if puedeAlguno(actor, d.permisos) {
			v := d.vistas
			if d.clave == "ventas" {
				v = vistasVentas(actor)
			}
			res = append(res, Disponible{Clave: d.clave, Titulo: d.titulo, Agrupar: orVacio(d.agrupar), Vistas: orVacio(v)})
		}
	}
	return res
}

func orVacio(xs []string) []string {
	if xs == nil {
		return []string{}
	}
	return xs
}

// La vista comercial pide pedidos o mostrador; la fiscal, facturación.
func vistasVentas(actor auth.Sesion) []string {
	var v []string
	if actor.Puede(auth.PermPedidosVer) || actor.Puede(auth.PermMostradorVer) {
		v = append(v, vistaComercio)
	}
	if actor.Puede(auth.PermFacturacionVer) {
		v = append(v, vistaFiscal)
	}
	return v
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

type Filtro struct {
	Desde, Hasta string
	SucursalID   *int64
	Agrupar      string
	Vista        string
	Pagina       int
}

type filtro struct {
	prov         int64
	sucursales   []int64
	desde, hasta time.Time
	agrupar      string
	vista        string
	pagina       int
}

func (f filtro) pgDesde() pgtype.Date { return pgtype.Date{Time: f.desde, Valid: true} }
func (f filtro) pgHasta() pgtype.Date { return pgtype.Date{Time: f.hasta, Valid: true} }

func leerFiltro(actor auth.Sesion, d definicion, in Filtro) (filtro, error) {
	var f filtro
	if actor.ProveedorID == nil {
		return f, ErrSoloCuenta
	}
	f.prov = *actor.ProveedorID
	var err error
	if f.sucursales, err = actor.SucursalesVisibles(in.SucursalID); err != nil {
		return f, err
	}
	hoy := fecha.Hoy()
	f.desde = time.Date(hoy.Year(), hoy.Month(), 1, 0, 0, 0, 0, time.UTC)
	f.hasta = hoy
	if in.Desde != "" {
		if f.desde, err = time.Parse(time.DateOnly, in.Desde); err != nil {
			return f, validacion.Nuevo("desde", "Fecha inválida")
		}
	}
	if in.Hasta != "" {
		if f.hasta, err = time.Parse(time.DateOnly, in.Hasta); err != nil {
			return f, validacion.Nuevo("hasta", "Fecha inválida")
		}
	}
	if f.hasta.Before(f.desde) {
		return f, validacion.Nuevo("hasta", "La fecha final va después de la inicial")
	}
	if f.hasta.Sub(f.desde) > (maxDias-1)*24*time.Hour {
		return f, validacion.Nuevof("hasta", "El rango es de máximo %d días", maxDias)
	}
	f.agrupar = in.Agrupar
	if len(d.agrupar) > 0 {
		if f.agrupar == "" {
			f.agrupar = d.agrupar[0]
		}
		if !slices.Contains(d.agrupar, f.agrupar) {
			return f, validacion.Nuevo("agrupar", "Agrupación inválida")
		}
	} else {
		f.agrupar = ""
	}
	if d.clave == "ventas" {
		vistas := vistasVentas(actor)
		f.vista = in.Vista
		if f.vista == "" && len(vistas) > 0 {
			f.vista = vistas[0]
		}
		if !slices.Contains(vistas, f.vista) {
			return f, ErrSinPermiso
		}
	}
	f.pagina = max(in.Pagina, 1)
	return f, nil
}

// ---------------------------------------------------------------------------
// Armar un informe
// ---------------------------------------------------------------------------

// Armar calcula un informe. csv: sin paginar (hasta 100 000 filas).
func (s *Service) Armar(ctx context.Context, actor auth.Sesion, clave string, in Filtro, csv bool) (Informe, error) {
	d, ok := buscar(clave)
	if !ok {
		return Informe{}, ErrNoExiste
	}
	if !puedeAlguno(actor, d.permisos) {
		return Informe{}, ErrSinPermiso
	}
	f, err := leerFiltro(actor, d, in)
	if err != nil {
		return Informe{}, err
	}
	inf := Informe{
		Clave: d.clave, Titulo: d.titulo, Desde: dia(f.desde), Hasta: dia(f.hasta), Sucursal: in.SucursalID,
		Agrupar: f.agrupar, Vista: f.vista, Notas: []string{},
	}
	switch clave {
	case "ventas":
		err = s.ventas(ctx, f, &inf)
	case "recaudo":
		err = s.recaudo(ctx, f, &inf)
	case "caja":
		err = s.caja(ctx, f, &inf)
	case "egresos":
		err = s.egresos(ctx, f, &inf)
	case "movimientos":
		err = s.movimientos(ctx, f, &inf, csv)
	case "cartera":
		err = s.cartera(ctx, f, &inf)
	case "iva":
		err = s.iva(ctx, f, &inf)
	case "rechazados":
		err = s.rechazados(ctx, f, &inf)
	}
	return inf, err
}

// Exportado deja constancia de una descarga (sin los datos, D8).
func (s *Service) Exportado(ctx context.Context, actor auth.Sesion, inf Informe, m auth.Meta) {
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: auditoria.InformeExportado, Entidad: "informe",
		IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"informe": inf.Clave, "desde": inf.Desde, "hasta": inf.Hasta, "sucursal_id": inf.Sucursal,
			"agrupar": inf.Agrupar, "vista": inf.Vista},
	})
}

func dia(t time.Time) string { return t.Format(time.DateOnly) }

func diaPg(d pgtype.Date) string {
	if !d.Valid {
		return ""
	}
	return dia(d.Time)
}

func horaPg(t pgtype.Timestamptz) string {
	if !t.Valid {
		return ""
	}
	return t.Time.In(colombia).Format("2006-01-02 15:04")
}

// ---------------------------------------------------------------------------
// Ventas (hallazgo 2: comercial y fiscal)
// ---------------------------------------------------------------------------

// renglon: una línea vendida (negativa si resta: devolución o nota crédito).
type renglon struct {
	fecha, sucursal, cliente, producto, vendedor, origen, documento string
	cantidad                                                        int64
	subtotal, descuento, base, iva                                  int64
	ivaPct                                                          int16
	total                                                           int64
}

func (s *Service) ventas(ctx context.Context, f filtro, inf *Informe) error {
	var rs []renglon
	var err error
	if f.vista == vistaFiscal {
		inf.Titulo = "Ventas (fiscal)"
		inf.Notas = append(inf.Notas, "Lo reportado a la DIAN: facturas y notas débito validadas, menos notas crédito. Solo documentos de producción.")
		rs, err = s.renglonesDocumentos(ctx, f, func(tipo, origen string) bool { return true })
	} else {
		inf.Titulo = "Ventas (comercial)"
		inf.Notas = append(inf.Notas, "Lo vendido, se facture o no: pedidos entregados y ventas de mostrador (menos devoluciones), "+
			"facturas directas y notas sobre facturas de pedidos o directas. Cada venta cuenta una sola vez.")
		rs, err = s.renglonesComerciales(ctx, f)
	}
	if err != nil {
		return err
	}
	inf.Tablas = append(inf.Tablas, tablaVentas(rs, f.agrupar))
	return nil
}

func (s *Service) renglonesComerciales(ctx context.Context, f filtro) ([]renglon, error) {
	var rs []renglon
	ped, err := s.q.InformeLineasPedidos(ctx, db.InformeLineasPedidosParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return nil, err
	}
	// El bono se reparte por línea como en el pedido (pedidos.CalcularTotales).
	for i := 0; i < len(ped); {
		j := i
		for j < len(ped) && ped[j].SubpedidoID == ped[i].SubpedidoID {
			j++
		}
		grupo := ped[i:j]
		lt := make([]pedidos.LineaTotal, len(grupo))
		for k, l := range grupo {
			precio := l.Precio
			lt[k] = pedidos.LineaTotal{Precio: &precio, Cantidad: l.Cantidad, IvaPct: l.IvaPct}
		}
		t := pedidos.CalcularTotales(lt, grupo[0].BonoAplicado.Int64)
		for k, l := range grupo {
			tl := t.Lineas[k]
			doc := fmt.Sprintf("Pedido %d", l.PedidoID)
			if l.Facturas != "" {
				doc += " · " + l.Facturas
			}
			rs = append(rs, renglon{
				fecha: diaPg(l.Fecha), sucursal: l.Sucursal, cliente: l.Cliente, producto: producto(l.Sku, l.Nombre),
				vendedor: vendedor(l.Vendedor), origen: "Pedido", documento: doc, cantidad: int64(l.Cantidad),
				subtotal: tl.Valor, descuento: tl.Descuento, base: tl.Base, iva: tl.IVA, ivaPct: l.IvaPct, total: tl.Total,
			})
		}
		i = j
	}
	mos, err := s.q.InformeLineasMostrador(ctx, db.InformeLineasMostradorParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return nil, err
	}
	for _, l := range mos {
		neto := int64(l.Cantidad - l.Devuelto)
		if neto <= 0 {
			continue
		}
		base := l.Precio * neto
		iva := (base*int64(l.IvaPct) + 50) / 100
		doc := fmt.Sprintf("%s-%04d", l.Prefijo, l.Numero)
		if l.Factura != "" {
			doc += " · " + l.Factura
		}
		rs = append(rs, renglon{
			fecha: diaPg(l.Fecha), sucursal: l.Sucursal, cliente: l.Cliente, producto: producto(l.Sku, l.Nombre),
			vendedor: vendedor(l.Vendedor), origen: "Mostrador", documento: doc, cantidad: neto,
			subtotal: base, base: base, iva: iva, ivaPct: l.IvaPct, total: base + iva,
		})
	}
	// Directas, y las notas sobre facturas de pedidos o directas (las del
	// mostrador ya están en sus devoluciones).
	docs, err := s.renglonesDocumentos(ctx, f, func(tipo, origen string) bool {
		if tipo == "factura" {
			return origen == "directa"
		}
		return origen == "pedido" || origen == "directa"
	})
	if err != nil {
		return nil, err
	}
	return append(rs, docs...), nil
}

func (s *Service) renglonesDocumentos(ctx context.Context, f filtro, incluir func(tipo, origen string) bool) ([]renglon, error) {
	filas, err := s.q.InformeLineasDocumentos(ctx, db.InformeLineasDocumentosParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return nil, err
	}
	nombres := map[string]string{"factura": "Factura", "nota_credito": "Nota crédito", "nota_debito": "Nota débito"}
	var rs []renglon
	for _, l := range filas {
		if !incluir(l.Tipo, l.OrigenFactura) {
			continue
		}
		signo := int64(1)
		if l.Tipo == "nota_credito" {
			signo = -1
		}
		bruto := l.Precio * int64(l.Cantidad)
		rs = append(rs, renglon{
			fecha: diaPg(l.Fecha), sucursal: l.Sucursal, cliente: l.Cliente, producto: producto(l.Codigo, l.Nombre),
			vendedor: vendedor(l.Vendedor), origen: nombres[l.Tipo], documento: l.Numero.String,
			cantidad: signo * int64(l.Cantidad), subtotal: signo * bruto, descuento: signo * l.Descuento, base: signo * l.Base,
			iva: signo * l.Iva, ivaPct: l.IvaPct, total: signo * l.Total,
		})
	}
	return rs, nil
}

func producto(codigo, nombre string) string {
	if codigo == "" || codigo == "CONCEPTO" {
		return nombre
	}
	return codigo + " · " + nombre
}

func vendedor(v string) string {
	if v == "" {
		return sinVendedor
	}
	return v
}

var columnasMontosVentas = []Columna{
	{"cantidad", "Cantidad", ColNumero},
	{"subtotal", "Subtotal", ColPesos},
	{"descuento", "Descuento", ColPesos},
	{"base", "Base", ColPesos},
	{"base_0", "Base 0 %", ColPesos},
	{"base_5", "Base 5 %", ColPesos},
	{"iva_5", "IVA 5 %", ColPesos},
	{"base_19", "Base 19 %", ColPesos},
	{"iva_19", "IVA 19 %", ColPesos},
	{"total", "Total", ColPesos},
}

func sumarRenglon(f Fila, r renglon) {
	sumar := func(k string, v int64) { f[k] = f[k].(int64) + v }
	sumar("cantidad", r.cantidad)
	sumar("subtotal", r.subtotal)
	sumar("descuento", r.descuento)
	sumar("base", r.base)
	switch r.ivaPct {
	case 5:
		sumar("base_5", r.base)
		sumar("iva_5", r.iva)
	case 19:
		sumar("base_19", r.base)
		sumar("iva_19", r.iva)
	default:
		sumar("base_0", r.base)
	}
	sumar("total", r.total)
}

func filaCeros(cols []Columna) Fila {
	f := Fila{}
	for _, c := range cols {
		if c.Tipo == ColPesos || c.Tipo == ColNumero {
			f[c.Clave] = int64(0)
		}
	}
	return f
}

func tablaVentas(rs []renglon, agrupar string) Tabla {
	totales := filaCeros(columnasMontosVentas)
	for _, r := range rs {
		sumarRenglon(totales, r)
	}
	if agrupar == "detalle" {
		cols := append([]Columna{
			{"fecha", "Fecha", ColFecha}, {"sucursal", "Sucursal", ColTexto}, {"origen", "Origen", ColTexto},
			{"documento", "Documento", ColTexto}, {"cliente", "Cliente", ColTexto}, {"vendedor", "Vendedor", ColTexto},
			{"producto", "Producto", ColTexto},
		}, columnasMontosVentas...)
		t := Tabla{Titulo: "Detalle", Columnas: cols, Filas: []Fila{}, Totales: totales}
		for _, r := range rs {
			fila := filaCeros(columnasMontosVentas)
			fila["fecha"], fila["sucursal"], fila["origen"], fila["documento"] = r.fecha, r.sucursal, r.origen, r.documento
			fila["cliente"], fila["vendedor"], fila["producto"] = r.cliente, r.vendedor, r.producto
			sumarRenglon(fila, r)
			t.Filas = append(t.Filas, fila)
		}
		return t
	}
	titulos := map[string]string{"dia": "Día", "cliente": "Cliente", "producto": "Producto", "vendedor": "Vendedor", "sucursal": "Sucursal"}
	tipoGrupo := ColTexto
	if agrupar == "dia" {
		tipoGrupo = ColFecha
	}
	cols := append([]Columna{{"grupo", titulos[agrupar], tipoGrupo}}, columnasMontosVentas...)
	grupos := map[string]Fila{}
	for _, r := range rs {
		clave := map[string]string{"dia": r.fecha, "cliente": r.cliente, "producto": r.producto, "vendedor": r.vendedor, "sucursal": r.sucursal}[agrupar]
		g, ok := grupos[clave]
		if !ok {
			g = filaCeros(columnasMontosVentas)
			g["grupo"] = clave
			grupos[clave] = g
		}
		sumarRenglon(g, r)
	}
	t := Tabla{Titulo: "Por " + strings.ToLower(titulos[agrupar]), Columnas: cols, Filas: ordenar(grupos, agrupar == "dia"), Totales: totales}
	return t
}

// ordenar: por día (ascendente) o por total (descendente).
func ordenar(grupos map[string]Fila, porClave bool) []Fila {
	res := make([]Fila, 0, len(grupos))
	for _, g := range grupos {
		res = append(res, g)
	}
	sort.SliceStable(res, func(i, j int) bool {
		if porClave {
			return res[i]["grupo"].(string) < res[j]["grupo"].(string)
		}
		ti, tj := res[i]["total"].(int64), res[j]["total"].(int64)
		if ti != tj {
			return ti > tj
		}
		return res[i]["grupo"].(string) < res[j]["grupo"].(string)
	})
	return res
}

// ---------------------------------------------------------------------------
// Recaudo y caja
// ---------------------------------------------------------------------------

var origenes = map[string]string{
	"venta": "Ventas de mostrador", "anulacion_venta": "Ventas de mostrador", "devolucion": "Ventas de mostrador",
	"recibo": "Recibos de caja", "anulacion_recibo": "Recibos de caja",
	"cobro_pedido": "Cobro de pedidos", "cobro_factura": "Facturas directas", "anulacion_cobro_factura": "Facturas directas",
	"devolucion_saldo_favor": "Devolución de saldo a favor", "ingreso": "Otros ingresos", "anulacion_ingreso": "Otros ingresos",
}

func cuentaTexto(medio, banco, numero string) string {
	if medio == "efectivo" {
		return "Efectivo"
	}
	if len(numero) > 4 {
		numero = "**** " + numero[len(numero)-4:]
	}
	return strings.TrimSpace(banco + " " + numero)
}

func (s *Service) recaudo(ctx context.Context, f filtro, inf *Informe) error {
	filas, err := s.q.InformeRecaudo(ctx, db.InformeRecaudoParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	inf.Notas = append(inf.Notas, "Lo que entró por ventas, recibos y otros ingresos, neto de anulaciones y devoluciones.")
	porCuenta, porOrigen := map[string]Fila{}, map[string]Fila{}
	total := int64(0)
	for _, r := range filas {
		c := cuentaTexto(r.Medio, r.Banco, r.CuentaNumero)
		g, ok := porCuenta[c]
		if !ok {
			g = Fila{"grupo": c, "valor": int64(0)}
			porCuenta[c] = g
		}
		g["valor"] = g["valor"].(int64) + r.Valor
		o := origenes[r.Origen]
		h, ok := porOrigen[o]
		if !ok {
			h = Fila{"grupo": o, "valor": int64(0), "movimientos": int64(0)}
			porOrigen[o] = h
		}
		h["valor"] = h["valor"].(int64) + r.Valor
		h["movimientos"] = h["movimientos"].(int64) + int64(r.Movimientos)
		total += r.Valor
	}
	conTotal := func(m map[string]Fila) []Fila {
		for _, g := range m {
			g["total"] = g["valor"]
		}
		return ordenar(m, false)
	}
	inf.Tablas = append(inf.Tablas,
		Tabla{Titulo: "Por medio de pago y cuenta", Columnas: []Columna{{"grupo", "Medio o cuenta", ColTexto}, {"valor", "Valor", ColPesos}},
			Filas: quitarTotal(conTotal(porCuenta)), Totales: Fila{"valor": total}},
		Tabla{Titulo: "Por origen", Columnas: []Columna{{"grupo", "Origen", ColTexto}, {"movimientos", "Movimientos", ColNumero},
			{"valor", "Valor", ColPesos}}, Filas: quitarTotal(conTotal(porOrigen)), Totales: Fila{"valor": total}},
	)
	return nil
}

func quitarTotal(fs []Fila) []Fila {
	for _, f := range fs {
		delete(f, "total")
	}
	return fs
}

func (s *Service) caja(ctx context.Context, f filtro, inf *Informe) error {
	saldos, err := s.q.InformeSaldosCaja(ctx, db.InformeSaldosCajaParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	cols := []Columna{{"grupo", "Caja o cuenta", ColTexto}, {"inicial", "Saldo inicial", ColPesos}, {"entradas", "Entradas", ColPesos},
		{"salidas", "Salidas", ColPesos}, {"final", "Saldo final", ColPesos}}
	t := Tabla{Titulo: "Saldos", Columnas: cols, Filas: []Fila{}, Totales: filaCeros(cols)}
	for _, r := range saldos {
		nombre := "Caja " + r.Sucursal
		if r.Medio != "efectivo" {
			nombre = cuentaTexto(r.Medio, r.Banco, r.CuentaNumero)
		}
		fila := Fila{"grupo": nombre, "inicial": r.Inicial, "entradas": r.Entradas, "salidas": r.Salidas, "final": r.Final}
		for _, k := range []string{"inicial", "entradas", "salidas", "final"} {
			t.Totales[k] = t.Totales[k].(int64) + fila[k].(int64)
		}
		t.Filas = append(t.Filas, fila)
	}
	turnos, err := s.q.InformeTurnos(ctx, db.InformeTurnosParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	ct := []Columna{{"sucursal", "Sucursal", ColTexto}, {"abierto_en", "Apertura", ColHora}, {"cerrado_en", "Cierre", ColHora},
		{"base", "Base", ColPesos}, {"esperado", "Esperado", ColPesos}, {"contado", "Contado", ColPesos},
		{"diferencia", "Diferencia", ColPesos}, {"abierto_por", "Abrió", ColTexto}, {"cerrado_por", "Cerró", ColTexto},
		{"nota", "Nota", ColTexto}}
	tt := Tabla{Titulo: "Turnos de caja", Columnas: ct, Filas: []Fila{}, Totales: Fila{"diferencia": int64(0)}}
	for _, r := range turnos {
		fila := Fila{"sucursal": r.Sucursal, "abierto_en": horaPg(r.AbiertoEn), "cerrado_en": horaPg(r.CerradoEn), "base": r.Base,
			"abierto_por": r.AbiertoPor, "cerrado_por": r.CerradoPor, "nota": r.NotaCierre}
		if r.Esperado.Valid && r.Contado.Valid {
			fila["esperado"], fila["contado"] = r.Esperado.Int64, r.Contado.Int64
			fila["diferencia"] = r.Contado.Int64 - r.Esperado.Int64
			tt.Totales["diferencia"] = tt.Totales["diferencia"].(int64) + fila["diferencia"].(int64)
		}
		tt.Filas = append(tt.Filas, fila)
	}
	inf.Tablas = append(inf.Tablas, t, tt)
	return nil
}

// ---------------------------------------------------------------------------
// Egresos y compras
// ---------------------------------------------------------------------------

type gasto struct {
	fecha, sucursal, categoria, tercero, origen, documento, concepto string
	deducible                                                        bool
	base, iva, retenciones, total                                    int64
}

func (s *Service) egresos(ctx context.Context, f filtro, inf *Informe) error {
	var gs []gasto
	egr, err := s.q.InformeEgresos(ctx, db.InformeEgresosParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	for _, e := range egr {
		gs = append(gs, gasto{fecha: diaPg(e.Fecha), sucursal: e.Sucursal, categoria: e.Categoria, tercero: e.Beneficiario,
			origen: "Egreso", documento: fmt.Sprintf("Egreso %d", e.ID), concepto: e.Concepto, deducible: e.Deducible,
			base: e.Valor, total: e.Valor})
	}
	com, err := s.q.InformeLineasCompras(ctx, db.InformeLineasComprasParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	for _, c := range com {
		doc := fmt.Sprintf("Compra %d", c.CompraID)
		if c.NumeroSoporte != "" {
			doc += " · " + c.NumeroSoporte
		}
		gs = append(gs, gasto{fecha: diaPg(c.Fecha), sucursal: c.Sucursal, categoria: c.Categoria, tercero: c.Tercero,
			origen: "Compra", documento: doc, concepto: c.Nombre, deducible: c.Deducible, base: c.Base, iva: c.Iva,
			retenciones: c.Retenciones, total: c.Total})
	}
	inf.Notas = append(inf.Notas, "Egresos sueltos y compras (el pago de una compra no se cuenta dos veces). "+
		"El total es con IVA, antes de retenciones.")
	montos := []Columna{{"base", "Base", ColPesos}, {"iva", "IVA", ColPesos}, {"retenciones", "Retenciones", ColPesos},
		{"total", "Total", ColPesos}, {"deducible", "Deducible", ColPesos}, {"no_deducible", "No deducible", ColPesos}}
	sumar := func(fila Fila, g gasto) {
		for k, v := range map[string]int64{"base": g.base, "iva": g.iva, "retenciones": g.retenciones, "total": g.total} {
			fila[k] = fila[k].(int64) + v
		}
		if g.deducible {
			fila["deducible"] = fila["deducible"].(int64) + g.total
		} else {
			fila["no_deducible"] = fila["no_deducible"].(int64) + g.total
		}
	}
	totales := filaCeros(montos)
	for _, g := range gs {
		sumar(totales, g)
	}
	if f.agrupar == "detalle" {
		cols := append([]Columna{{"fecha", "Fecha", ColFecha}, {"sucursal", "Sucursal", ColTexto}, {"origen", "Origen", ColTexto},
			{"documento", "Documento", ColTexto}, {"tercero", "Tercero", ColTexto}, {"categoria", "Categoría", ColTexto},
			{"concepto", "Concepto", ColTexto}}, montos...)
		t := Tabla{Titulo: "Detalle", Columnas: cols, Filas: []Fila{}, Totales: totales}
		for _, g := range gs {
			fila := filaCeros(montos)
			fila["fecha"], fila["sucursal"], fila["origen"], fila["documento"] = g.fecha, g.sucursal, g.origen, g.documento
			fila["tercero"], fila["categoria"], fila["concepto"] = g.tercero, g.categoria, g.concepto
			sumar(fila, g)
			t.Filas = append(t.Filas, fila)
		}
		inf.Tablas = append(inf.Tablas, t)
		return nil
	}
	titulo := map[string]string{"categoria": "Categoría", "tercero": "Tercero"}[f.agrupar]
	grupos := map[string]Fila{}
	for _, g := range gs {
		clave := g.categoria
		if f.agrupar == "tercero" {
			clave = g.tercero
		}
		fila, ok := grupos[clave]
		if !ok {
			fila = filaCeros(montos)
			fila["grupo"] = clave
			grupos[clave] = fila
		}
		sumar(fila, g)
	}
	cols := append([]Columna{{"grupo", titulo, ColTexto}}, montos...)
	inf.Tablas = append(inf.Tablas, Tabla{Titulo: "Por " + strings.ToLower(titulo), Columnas: cols, Filas: ordenar(grupos, false), Totales: totales})
	return nil
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------

var tiposMovimiento = map[string]string{
	"venta": "Venta de mostrador", "anulacion_venta": "Anulación de venta", "devolucion": "Devolución de mostrador",
	"recibo": "Recibo de caja", "anulacion_recibo": "Anulación de recibo", "cobro_pedido": "Cobro de pedido",
	"ingreso": "Otro ingreso", "anulacion_ingreso": "Anulación de ingreso", "egreso": "Egreso", "anulacion_egreso": "Anulación de egreso",
	"traslado": "Traslado", "saldo_inicial": "Saldo inicial", "cobro_factura": "Cobro de factura",
	"anulacion_cobro_factura": "Anulación de cobro de factura", "devolucion_saldo_favor": "Devolución de saldo a favor",
	"reintegro_compra": "Reintegro de compra", "anulacion_reintegro_compra": "Anulación de reintegro",
	"factura": "Factura", "nota_credito": "Nota crédito", "nota_debito": "Nota débito",
	"documento_soporte": "Documento soporte", "nota_ajuste": "Nota de ajuste",
	"factura_proveedor": "Compra con factura del proveedor", "anulacion_compra": "Anulación de compra",
}

func (s *Service) movimientos(ctx context.Context, f filtro, inf *Informe, csv bool) error {
	limite, desde := int32(porPagina), int32((f.pagina-1)*porPagina)
	if csv {
		limite, desde = maxFilasCSV, 0
	}
	filas, err := s.q.InformeMovimientos(ctx, db.InformeMovimientosParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(), Limite: limite, Desplazamiento: desde,
	})
	if err != nil {
		return err
	}
	inf.Notas = append(inf.Notas, "Dinero (caja y cuentas), documentos electrónicos validados y compras, del más reciente al más antiguo.")
	cols := []Columna{{"momento", "Fecha y hora", ColHora}, {"tipo", "Tipo", ColTexto}, {"sucursal", "Sucursal", ColTexto},
		{"referencia", "Referencia", ColTexto}, {"detalle", "Detalle", ColTexto}, {"medio", "Medio", ColTexto}, {"valor", "Valor", ColPesos}}
	t := Tabla{Titulo: "Movimientos", Columnas: cols, Filas: []Fila{}, Pagina: f.pagina}
	for _, r := range filas {
		t.TotalFilas = int(r.TotalFilas)
		tipo := tiposMovimiento[r.Tipo]
		if r.Clase == "compra" && r.Tipo == "documento_soporte" {
			tipo = "Compra con documento soporte"
		}
		if tipo == "" {
			tipo = r.Tipo
		}
		t.Filas = append(t.Filas, Fila{"momento": horaPg(r.Momento), "tipo": tipo, "sucursal": r.Sucursal, "referencia": r.Referencia,
			"detalle": r.Detalle, "medio": r.Medio, "valor": r.Valor})
	}
	inf.Tablas = append(inf.Tablas, t)
	return nil
}

// ---------------------------------------------------------------------------
// Cartera a la fecha de corte (la fecha final del rango)
// ---------------------------------------------------------------------------

func (s *Service) cartera(ctx context.Context, f filtro, inf *Informe) error {
	corte := f.hasta
	fin := time.Date(corte.Year(), corte.Month(), corte.Day()+1, 0, 0, 0, 0, colombia)
	filas, err := s.q.InformeCartera(ctx, db.InformeCarteraParams{
		Corte: pgtype.Date{Time: corte, Valid: true}, Fin: pgtype.Timestamptz{Time: fin, Valid: true},
		ProveedorID: f.prov, SucursalIds: f.sucursales,
	})
	if err != nil {
		return err
	}
	inf.Desde = inf.Hasta
	inf.Notas = append(inf.Notas, "Lo que se debía al cierre del "+dia(corte)+", por edades de vencimiento. "+
		"Los intereses de mora llegan en la fase 10.")
	cols := []Columna{{"cliente", "Cliente", ColTexto}, {"nit", "Documento", ColTexto}, {"por_entregar", "Por entregar", ColPesos},
		{"al_dia", "Al día", ColPesos}, {"d1_30", "1 a 30 días", ColPesos}, {"d31_60", "31 a 60", ColPesos},
		{"d61_90", "61 a 90", ColPesos}, {"d90_mas", "Más de 90", ColPesos}, {"total", "Total", ColPesos},
		{"saldo_favor", "Saldo a favor", ColPesos}, {"cupo", "Cupo", ColPesos}}
	t := Tabla{Titulo: "Cartera por cliente", Columnas: cols, Filas: []Fila{}, Totales: filaCeros(cols)}
	delete(t.Totales, "cupo")
	for _, r := range filas {
		total := r.PorEntregar + r.AlDia + r.D130 + r.D3160 + r.D6190 + r.D90Mas
		fila := Fila{"cliente": r.RazonSocial, "nit": r.Nit, "por_entregar": r.PorEntregar, "al_dia": r.AlDia, "d1_30": r.D130,
			"d31_60": r.D3160, "d61_90": r.D6190, "d90_mas": r.D90Mas, "total": total, "saldo_favor": r.SaldoFavor}
		if r.ConCupo {
			fila["cupo"] = r.Cupo
		}
		for _, k := range []string{"por_entregar", "al_dia", "d1_30", "d31_60", "d61_90", "d90_mas", "total", "saldo_favor"} {
			t.Totales[k] = t.Totales[k].(int64) + fila[k].(int64)
		}
		t.Filas = append(t.Filas, fila)
	}
	inf.Tablas = append(inf.Tablas, t)
	return nil
}

// ---------------------------------------------------------------------------
// IVA
// ---------------------------------------------------------------------------

func (s *Service) iva(ctx context.Context, f filtro, inf *Informe) error {
	ventas, err := s.renglonesDocumentos(ctx, f, func(string, string) bool { return true })
	if err != nil {
		return err
	}
	compras, err := s.q.InformeLineasCompras(ctx, db.InformeLineasComprasParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	inf.Notas = append(inf.Notas, "Generado: facturas y notas validadas de producción. Descontable: el IVA de las compras registradas "+
		"(los egresos sueltos no llevan IVA). Es una guía para el contador, no la declaración.")
	cols := []Columna{{"tarifa", "Tarifa", ColTexto}, {"base_ventas", "Base ventas", ColPesos}, {"iva_generado", "IVA generado", ColPesos},
		{"base_compras", "Base compras", ColPesos}, {"iva_descontable", "IVA descontable", ColPesos}, {"neto", "Neto", ColPesos}}
	porTarifa := map[int16]Fila{}
	fila := func(pct int16) Fila {
		f, ok := porTarifa[pct]
		if !ok {
			f = filaCeros(cols)
			f["tarifa"] = fmt.Sprintf("%d %%", pct)
			porTarifa[pct] = f
		}
		return f
	}
	for _, pct := range []int16{0, 5, 19} {
		fila(pct)
	}
	for _, r := range ventas {
		x := fila(r.ivaPct)
		x["base_ventas"] = x["base_ventas"].(int64) + r.base
		x["iva_generado"] = x["iva_generado"].(int64) + r.iva
	}
	for _, c := range compras {
		x := fila(c.IvaPct)
		x["base_compras"] = x["base_compras"].(int64) + c.Base
		x["iva_descontable"] = x["iva_descontable"].(int64) + c.Iva
	}
	t := Tabla{Titulo: "IVA por tarifa", Columnas: cols, Filas: []Fila{}, Totales: filaCeros(cols)}
	for _, pct := range []int16{0, 5, 19} {
		x := porTarifa[pct]
		x["neto"] = x["iva_generado"].(int64) - x["iva_descontable"].(int64)
		for _, k := range []string{"base_ventas", "iva_generado", "base_compras", "iva_descontable", "neto"} {
			t.Totales[k] = t.Totales[k].(int64) + x[k].(int64)
		}
		t.Filas = append(t.Filas, x)
	}
	inf.Tablas = append(inf.Tablas, t)
	return nil
}

// ---------------------------------------------------------------------------
// Documentos rechazados
// ---------------------------------------------------------------------------

func (s *Service) rechazados(ctx context.Context, f filtro, inf *Informe) error {
	filas, err := s.q.InformeRechazados(ctx, db.InformeRechazadosParams{
		ProveedorID: f.prov, SucursalIds: f.sucursales, Desde: f.pgDesde(), Hasta: f.pgHasta(),
	})
	if err != nil {
		return err
	}
	inf.Notas = append(inf.Notas, "Rechazados por la DIAN o todavía sin respuesta de Factus. Incluye los de prueba.")
	cols := []Columna{{"id", "Documento", ColNumero}, {"creado_en", "Creado", ColHora}, {"tipo", "Tipo", ColTexto},
		{"estado", "Estado", ColTexto}, {"ambiente", "Ambiente", ColTexto}, {"sucursal", "Sucursal", ColTexto},
		{"contraparte", "Cliente o vendedor", ColTexto}, {"total", "Total", ColPesos}, {"intentos", "Intentos", ColNumero},
		{"error", "Último error", ColTexto}}
	t := Tabla{Titulo: "Documentos con problemas", Columnas: cols, Filas: []Fila{}}
	estados := map[string]string{"rechazada": "Rechazado", "enviando": "Sin respuesta"}
	ambientes := map[string]string{"sandbox": "Prueba", "produccion": "Producción"}
	for _, r := range filas {
		t.Filas = append(t.Filas, Fila{"id": r.ID, "creado_en": horaPg(r.CreadoEn), "tipo": tiposMovimiento[r.Tipo],
			"estado": estados[r.Estado], "ambiente": ambientes[r.Ambiente], "sucursal": r.Sucursal, "contraparte": r.Contraparte,
			"total": r.Total, "intentos": int64(r.Intentos), "error": r.UltimoError})
	}
	inf.Tablas = append(inf.Tablas, t)
	return nil
}
