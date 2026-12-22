// Package factus habla con la API v2 de Factus (https://developers.factus.com.co).
// El resto del sistema usa la interfaz Facturador y los tipos neutrales de este
// archivo (Documento, Rango, Resultado): cambiar de proveedor no toca la
// facturación (docs/plan-fase6-7-facturacion.md, D3).
//
// Solo la API llama a Factus; el navegador nunca ve credenciales ni tokens.
package factus

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Credenciales de una conexión. Clave identifica la conexión (para el token en memoria).
type Credenciales struct {
	Clave        string
	BaseURL      string
	ClientID     string
	ClientSecret string
	Usuario      string
	Password     string
}

type Rango struct {
	ID         int64   `json:"id"`
	Documento  string  `json:"documento"`
	Prefijo    string  `json:"prefijo"`
	Desde      int64   `json:"desde"`
	Hasta      int64   `json:"hasta"`
	Actual     int64   `json:"actual"`
	Resolucion string  `json:"resolucion"`
	Vence      *string `json:"vence"`
	Activo     bool    `json:"activo"`
}

// Tipos de documento.
const (
	Factura     = "factura"
	NotaCredito = "nota_credito"
	NotaDebito  = "nota_debito"
	// Compras (fase 8): la contraparte es el vendedor ("provider" en Factus).
	DocumentoSoporte = "documento_soporte"
	NotaAjuste       = "nota_ajuste"
)

// Códigos de retención de la DIAN (withholding_taxes).
const (
	ReteIVA   = "05" // sobre el IVA de la línea
	ReteRenta = "06" // retención en la fuente, sobre la base
	ReteICA   = "07" // sobre la base
)

type Cliente struct {
	TipoDocumento     string // código DIAN: 13 cédula, 31 NIT…
	Numero            string // sin DV
	DV                string
	Juridica          bool
	RazonSocial       string
	Direccion         string
	Email             string
	Telefono          string
	Tributo           string // 01 o ZZ
	Responsabilidades []string
	Municipio         string // código DANE
}

type Linea struct {
	Codigo      string
	Nombre      string
	Unidad      string // código DIAN de la unidad
	Cantidad    int64
	Precio      int64 // unitario, sin IVA ni descuento
	Descuento   int64 // de toda la línea
	IvaPct      int16
	Retenciones []Retencion // documento soporte y nota de ajuste
}

// Retencion: código DIAN y tarifa en centésimas de punto (350 = 3,50 %).
type Retencion struct {
	Codigo string
	Tarifa int32
}

type Pago struct {
	Credito bool
	Medio   string // efectivo | transferencia
	Valor   int64
	Vence   string // AAAA-MM-DD, a crédito
}

type Documento struct {
	Tipo          string
	Referencia    string
	RangoID       int64
	Observacion   string
	FacturaNumero string  // de una nota (o el documento soporte de una nota de ajuste)
	Concepto      int     // de una nota
	Cliente       Cliente // en un documento soporte, el vendedor
	Lineas        []Linea
	Pagos         []Pago
	Redondeo      int64 // diferencia entre los pagos y el total de Factus
}

type Resultado struct {
	Numero     string
	CUFE       string // CUFE de la factura o CUDE de la nota
	QR         string
	URLPublica string
	Validada   bool
	Errores    map[string]any // advertencias de la DIAN
	Total      int64
}

// Facturador es lo que la facturación necesita de un proveedor.
type Facturador interface {
	Rangos(ctx context.Context, cr Credenciales) ([]Rango, error)
	Emitir(ctx context.Context, cr Credenciales, d Documento) (Resultado, error)
	Borrar(ctx context.Context, cr Credenciales, tipo, referencia string) error
	Descargar(ctx context.Context, cr Credenciales, tipo, numero, formato string) ([]byte, error)
}

var (
	// ErrNoDisponible: Factus no respondió o falló de su lado. Se reintenta.
	ErrNoDisponible = errors.New("factus no está disponible")
	// ErrPendiente: hay un documento pendiente sin validar con esa referencia (409).
	ErrPendiente = errors.New("hay un documento pendiente sin validar")
	// ErrCredenciales: Factus no aceptó las credenciales.
	ErrCredenciales = errors.New("factus no aceptó las credenciales")
)

// ErrRechazo: Factus o la DIAN rechazaron el documento (datos inválidos).
type ErrRechazo struct {
	Mensaje string
	Errores map[string]any
}

func (e *ErrRechazo) Error() string { return e.Mensaje }

// ---------------------------------------------------------------------------
// Cliente HTTP
// ---------------------------------------------------------------------------

type token struct {
	acceso, renovar string
	vence           time.Time
}

type API struct {
	http   *http.Client
	mu     sync.Mutex
	tokens map[string]token
}

func Nuevo() *API {
	return &API{http: &http.Client{Timeout: 35 * time.Second}, tokens: map[string]token{}}
}

func (a *API) token(ctx context.Context, cr Credenciales, forzar bool) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	t, ok := a.tokens[cr.Clave]
	if ok && !forzar && time.Now().Before(t.vence) {
		return t.acceso, nil
	}
	form := url.Values{"client_id": {cr.ClientID}, "client_secret": {cr.ClientSecret}}
	if ok && t.renovar != "" && !forzar {
		form.Set("grant_type", "refresh_token")
		form.Set("refresh_token", t.renovar)
	} else {
		form.Set("grant_type", "password")
		form.Set("username", cr.Usuario)
		form.Set("password", cr.Password)
	}
	nuevo, err := a.pedirToken(ctx, cr, form)
	if err != nil && form.Get("grant_type") == "refresh_token" {
		form = url.Values{"client_id": {cr.ClientID}, "client_secret": {cr.ClientSecret}, "grant_type": {"password"},
			"username": {cr.Usuario}, "password": {cr.Password}}
		nuevo, err = a.pedirToken(ctx, cr, form)
	}
	if err != nil {
		delete(a.tokens, cr.Clave)
		return "", err
	}
	a.tokens[cr.Clave] = nuevo
	return nuevo.acceso, nil
}

func (a *API) pedirToken(ctx context.Context, cr Credenciales, form url.Values) (token, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cr.BaseURL+"/oauth/token", strings.NewReader(form.Encode()))
	if err != nil {
		return token{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := a.http.Do(req)
	if err != nil {
		return token{}, fmt.Errorf("%w: %v", ErrNoDisponible, err)
	}
	defer res.Body.Close()
	cuerpo, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode >= 500 {
		return token{}, ErrNoDisponible
	}
	if res.StatusCode != http.StatusOK {
		return token{}, ErrCredenciales
	}
	var r struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		ExpiresIn    int    `json:"expires_in"`
	}
	if err := json.Unmarshal(cuerpo, &r); err != nil || r.AccessToken == "" {
		return token{}, ErrCredenciales
	}
	dura := time.Duration(max(r.ExpiresIn, 120)) * time.Second
	return token{acceso: r.AccessToken, renovar: r.RefreshToken, vence: time.Now().Add(dura - time.Minute)}, nil
}

// llamar hace una petición con el token. Un 401 renueva el token una vez; un
// 429 espera lo que diga Factus (hasta 15 s) una vez.
func (a *API) llamar(ctx context.Context, cr Credenciales, metodo, ruta string, cuerpo any) (map[string]any, error) {
	var datos []byte
	if cuerpo != nil {
		var err error
		if datos, err = json.Marshal(cuerpo); err != nil {
			return nil, err
		}
	}
	forzar := false
	for intento := 0; intento < 3; intento++ {
		tok, err := a.token(ctx, cr, forzar)
		if err != nil {
			return nil, err
		}
		req, err := http.NewRequestWithContext(ctx, metodo, cr.BaseURL+ruta, bytes.NewReader(datos))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		req.Header.Set("Accept", "application/json")
		req.Header.Set("Content-Type", "application/json")
		res, err := a.http.Do(req)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrNoDisponible, err)
		}
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 20<<20))
		res.Body.Close()
		var r map[string]any
		_ = json.Unmarshal(raw, &r)
		switch {
		case res.StatusCode == http.StatusUnauthorized && !forzar:
			forzar = true
			continue
		case res.StatusCode == http.StatusTooManyRequests:
			espera, _ := strconv.Atoi(res.Header.Get("Retry-After"))
			if espera <= 0 || espera > 15 || intento > 0 {
				return nil, ErrNoDisponible
			}
			select {
			case <-time.After(time.Duration(espera) * time.Second):
			case <-ctx.Done():
				return nil, ctx.Err()
			}
			continue
		case res.StatusCode == http.StatusConflict:
			return nil, ErrPendiente
		case res.StatusCode >= 500:
			return nil, ErrNoDisponible
		case res.StatusCode == http.StatusUnauthorized:
			return nil, ErrCredenciales
		case res.StatusCode >= 400:
			return nil, rechazo(r, res.StatusCode)
		}
		return r, nil
	}
	return nil, ErrNoDisponible
}

func rechazo(r map[string]any, status int) *ErrRechazo {
	e := &ErrRechazo{Mensaje: fmt.Sprintf("Factus respondió %d", status), Errores: map[string]any{}}
	if m, ok := r["message"].(string); ok && m != "" {
		e.Mensaje = m
	}
	for _, clave := range []string{"data", "errors"} {
		if m, ok := r[clave].(map[string]any); ok {
			if errs, ok := m["errors"].(map[string]any); ok {
				e.Errores = errs
			} else if clave == "errors" {
				e.Errores = m
			}
		}
	}
	return e
}

// ---------------------------------------------------------------------------
// Operaciones
// ---------------------------------------------------------------------------

func (a *API) Rangos(ctx context.Context, cr Credenciales) ([]Rango, error) {
	r, err := a.llamar(ctx, cr, http.MethodGet, "/v2/numbering-ranges?filter%5Bis_active%5D=1", nil)
	if err != nil {
		return nil, err
	}
	var res []Rango
	for _, o := range lista(r["data"]) {
		res = append(res, Rango{
			ID: entero(o["id"]), Documento: texto(o["document"]), Prefijo: texto(o["prefix"]),
			Desde: entero(o["from"]), Hasta: entero(o["to"]), Actual: entero(o["current"]),
			Resolucion: texto(o["resolution_number"]), Vence: textoOpcional(o["end_date"]), Activo: verdad(o["is_active"], true),
		})
	}
	return res, nil
}

func rutaDe(tipo string) string {
	switch tipo {
	case NotaCredito:
		return "/v2/credit-notes"
	case NotaDebito:
		return "/v2/debit-notes"
	case DocumentoSoporte:
		return "/v2/support-documents"
	case NotaAjuste:
		return "/v2/adjustment-notes"
	default:
		return "/v2/bills"
	}
}

func (a *API) Emitir(ctx context.Context, cr Credenciales, d Documento) (Resultado, error) {
	r, err := a.llamar(ctx, cr, http.MethodPost, rutaDe(d.Tipo)+"/validate", Cuerpo(d))
	if err != nil {
		return Resultado{}, err
	}
	doc := buscarDocumento(r["data"])
	if doc == nil {
		return Resultado{}, fmt.Errorf("%w: respuesta sin documento", ErrNoDisponible)
	}
	res := Resultado{
		Numero: texto(doc["number"]), CUFE: primero(texto(doc["cufe"]), texto(doc["cude"]), texto(doc["cuds"])),
		Validada: verdad(doc["is_validated"], doc["cufe"] != nil || doc["cude"] != nil || doc["cuds"] != nil),
		QR:       texto(doc["qr"]), URLPublica: texto(doc["public_url"]),
	}
	if l, ok := doc["links"].(map[string]any); ok {
		res.QR, res.URLPublica = primero(texto(l["qr"]), res.QR), primero(texto(l["public_url"]), res.URLPublica)
	}
	if t, ok := doc["totals"].(map[string]any); ok {
		res.Total = pesos(t["total"])
	} else {
		res.Total = pesos(doc["total"])
	}
	if e, ok := doc["errors"].(map[string]any); ok && len(e) > 0 {
		res.Errores = e
	}
	if res.Numero == "" || res.CUFE == "" {
		return res, &ErrRechazo{Mensaje: "Factus no devolvió el número o el CUFE", Errores: res.Errores}
	}
	return res, nil
}

func (a *API) Borrar(ctx context.Context, cr Credenciales, tipo, referencia string) error {
	_, err := a.llamar(ctx, cr, http.MethodDelete, rutaDe(tipo)+"/destroy/reference/"+url.PathEscape(referencia), nil)
	return err
}

// Descargar trae el PDF o el XML (formato "pdf" o "xml"), que Factus manda en base64.
func (a *API) Descargar(ctx context.Context, cr Credenciales, tipo, numero, formato string) ([]byte, error) {
	r, err := a.llamar(ctx, cr, http.MethodGet, rutaDe(tipo)+"/"+url.PathEscape(numero)+"/download-"+formato, nil)
	if err != nil {
		return nil, err
	}
	d, _ := r["data"].(map[string]any)
	b64 := texto(d[formato+"_base_64_encoded"])
	if b64 == "" {
		return nil, fmt.Errorf("%w: sin %s", ErrNoDisponible, formato)
	}
	return base64.StdEncoding.DecodeString(b64)
}

// ---------------------------------------------------------------------------
// Cuerpo de la petición (API v2)
// ---------------------------------------------------------------------------

func dosDecimales(v int64) string { return fmt.Sprintf("%d.00", v) }

// tarifa: 350 → "3.50".
func tarifa(centesimas int32) string { return fmt.Sprintf("%d.%02d", centesimas/100, centesimas%100) }

func compra(tipo string) bool { return tipo == DocumentoSoporte || tipo == NotaAjuste }

// Cuerpo arma el JSON de Factus v2 para una factura o una nota.
func Cuerpo(d Documento) map[string]any {
	c := d.Cliente
	cliente := map[string]any{
		"identification_document_code": c.TipoDocumento,
		"identification":               c.Numero,
		"legal_organization_code":      map[bool]string{true: "1", false: "2"}[c.Juridica],
		"tribute_code":                 primero(c.Tributo, "ZZ"),
		"responsibilities":             c.Responsabilidades,
		"country_code":                 "CO",
	}
	if c.Juridica {
		cliente["company"] = c.RazonSocial
	} else {
		cliente["names"] = c.RazonSocial
	}
	for clave, v := range map[string]string{"dv": c.DV, "address": c.Direccion, "email": c.Email, "phone": c.Telefono, "municipality_code": c.Municipio} {
		if v != "" {
			cliente[clave] = v
		}
	}
	items := make([]map[string]any, 0, len(d.Lineas))
	for _, l := range d.Lineas {
		imp := map[string]any{"code": "01", "rate": fmt.Sprintf("%d.00", l.IvaPct)}
		if l.IvaPct == 0 {
			imp["is_excluded"] = true
		}
		it := map[string]any{
			"code_reference": l.Codigo, "name": l.Nombre, "quantity": strconv.FormatInt(l.Cantidad, 10),
			"price": dosDecimales(l.Precio), "unit_measure_code": primero(l.Unidad, "94"), "standard_code": "999",
			"taxes": []map[string]any{imp},
		}
		if l.Descuento > 0 {
			it["discount_amount"] = dosDecimales(l.Descuento)
		}
		if compra(d.Tipo) {
			// El documento soporte pide la tasa de descuento; nuestras compras no llevan.
			it["discount_rate"] = "0.00"
			delete(it, "discount_amount")
			if len(l.Retenciones) > 0 {
				rets := make([]map[string]any, 0, len(l.Retenciones))
				for _, r := range l.Retenciones {
					rets = append(rets, map[string]any{"code": r.Codigo, "rate": tarifa(r.Tarifa)})
				}
				it["withholding_taxes"] = rets
			}
		}
		items = append(items, it)
	}
	pagos := make([]map[string]any, 0, len(d.Pagos))
	for _, p := range d.Pagos {
		pg := map[string]any{"payment_form": "1", "payment_method_code": "10", "amount": dosDecimales(p.Valor)}
		if p.Medio == "transferencia" {
			pg["payment_method_code"] = "47"
		}
		if p.Credito {
			pg["payment_form"], pg["due_date"] = "2", p.Vence
		}
		pagos = append(pagos, pg)
	}
	cuerpo := map[string]any{
		"reference_code": d.Referencia, "customer": cliente, "items": items, "payment_details": pagos, "send_email": true,
	}
	if compra(d.Tipo) {
		// El vendedor va como "provider", con el nombre en "names" (y la empresa en "company").
		delete(cuerpo, "customer")
		delete(cuerpo, "send_email")
		delete(cliente, "tribute_code")
		delete(cliente, "responsibilities")
		cliente["names"] = c.RazonSocial
		cuerpo["provider"] = cliente
	}
	if d.RangoID > 0 {
		cuerpo["numbering_range_id"] = d.RangoID
	}
	if d.Observacion != "" {
		cuerpo["observation"] = d.Observacion
	}
	if d.Redondeo != 0 {
		cuerpo["cash_rounding_amount"] = fmt.Sprintf("%d.00", d.Redondeo)
	}
	switch d.Tipo {
	case NotaCredito:
		cuerpo["bill_number"], cuerpo["correction_concept_code"], cuerpo["customization_id"] = d.FacturaNumero, strconv.Itoa(d.Concepto), "20"
	case NotaDebito:
		cuerpo["bill_number"], cuerpo["correction_concept_code"], cuerpo["customization_id"] = d.FacturaNumero, strconv.Itoa(d.Concepto), "30"
	case NotaAjuste:
		cuerpo["support_document_number"], cuerpo["correction_concept_code"] = d.FacturaNumero, strconv.Itoa(d.Concepto)
	case DocumentoSoporte:
	default:
		cuerpo["document"], cuerpo["operation_type"] = "01", "10"
	}
	return cuerpo
}

// ---------------------------------------------------------------------------
// Lectura tolerante de las respuestas (la forma exacta se confirma en el sandbox)
// ---------------------------------------------------------------------------

// buscarDocumento: el primer objeto que tenga "number" (data, data.bill, data.credit_note…).
func buscarDocumento(v any) map[string]any {
	m, ok := v.(map[string]any)
	if !ok {
		return nil
	}
	if _, ok := m["number"]; ok {
		return m
	}
	for _, clave := range []string{"bill", "credit_note", "debit_note", "support_document", "adjustment_note", "document"} {
		if d := buscarDocumento(m[clave]); d != nil {
			return d
		}
	}
	return nil
}

func lista(v any) []map[string]any {
	switch x := v.(type) {
	case []any:
		var res []map[string]any
		for _, e := range x {
			if m, ok := e.(map[string]any); ok {
				res = append(res, m)
			}
		}
		return res
	case map[string]any:
		return lista(x["data"])
	}
	return nil
}

func texto(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	return ""
}

func textoOpcional(v any) *string {
	if t := texto(v); t != "" {
		return &t
	}
	return nil
}

func entero(v any) int64 {
	switch x := v.(type) {
	case float64:
		return int64(x)
	case string:
		n, _ := strconv.ParseInt(x, 10, 64)
		return n
	}
	return 0
}

// pesos: "89250.00" → 89250 (redondeado).
func pesos(v any) int64 {
	switch x := v.(type) {
	case float64:
		return int64(x + 0.5)
	case string:
		f, err := strconv.ParseFloat(x, 64)
		if err != nil {
			return 0
		}
		return int64(f + 0.5)
	}
	return 0
}

func verdad(v any, porDefecto bool) bool {
	switch x := v.(type) {
	case bool:
		return x
	case float64:
		return x != 0
	}
	return porDefecto
}

func primero(vs ...string) string {
	for _, v := range vs {
		if v != "" {
			return v
		}
	}
	return ""
}
