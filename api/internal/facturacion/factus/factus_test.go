package factus

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestCliente(t *testing.T) {
	var logins, validaciones atomic.Int32
	var ultimo map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/oauth/token":
			_ = r.ParseForm()
			if r.Form.Get("password") != "clave" && r.Form.Get("grant_type") == "password" {
				w.WriteHeader(401)
				return
			}
			logins.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "tok" + r.Form.Get("grant_type"), "refresh_token": "ref", "expires_in": 3600})
		case r.Header.Get("Authorization") == "":
			w.WriteHeader(401)
		case r.URL.Path == "/v2/numbering-ranges":
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"data": []any{
				map[string]any{"id": 8, "document": "Factura de Venta", "prefix": "SETP", "from": 990000000, "to": 995000000, "current": 990000550, "is_active": 1},
			}}})
		case r.URL.Path == "/v2/bills/validate":
			n := validaciones.Add(1)
			_ = json.NewDecoder(r.Body).Decode(&ultimo)
			if n == 1 { // la primera vez el token "venció"
				w.WriteHeader(401)
				return
			}
			switch ultimo["reference_code"] {
			case "F-409":
				w.WriteHeader(409)
				_, _ = w.Write([]byte(`{"message":"pendiente"}`))
			case "F-422":
				w.WriteHeader(422)
				_, _ = w.Write([]byte(`{"message":"Documento inválido","data":{"errors":{"customer.identification":"requerido"}}}`))
			default:
				_ = json.NewEncoder(w).Encode(map[string]any{"status": "Created", "data": map[string]any{"bill": map[string]any{
					"number": "SETP990000550", "cufe": "abc123", "is_validated": true, "links": map[string]any{"qr": "https://qr", "public_url": "https://ver"},
					"totals": map[string]any{"total": "89250.00"},
				}}})
			}
		case strings.HasSuffix(r.URL.Path, "/download-pdf"):
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"pdf_base_64_encoded": base64.StdEncoding.EncodeToString([]byte("%PDF-1.4"))}})
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()

	ctx := context.Background()
	a := Nuevo()
	cr := Credenciales{Clave: "1", BaseURL: srv.URL, ClientID: "id", ClientSecret: "s", Usuario: "u@x.co", Password: "clave"}

	if _, err := a.Rangos(ctx, Credenciales{Clave: "2", BaseURL: srv.URL, Password: "mala"}); !errors.Is(err, ErrCredenciales) {
		t.Fatalf("credenciales malas: %v", err)
	}
	rangos, err := a.Rangos(ctx, cr)
	if err != nil || len(rangos) != 1 || rangos[0].ID != 8 || rangos[0].Prefijo != "SETP" || !rangos[0].Activo {
		t.Fatalf("rangos: %+v %v", rangos, err)
	}

	doc := Documento{Tipo: Factura, Referencia: "F-1", RangoID: 8,
		Cliente: Cliente{TipoDocumento: "31", Numero: "900123456", DV: "8", Juridica: true, RazonSocial: "Ferretería", Tributo: "ZZ", Responsabilidades: []string{"R-99-PN"}, Municipio: "52001"},
		Lineas:  []Linea{{Codigo: "M-1", Nombre: "Martillo", Unidad: "94", Cantidad: 3, Precio: 25000, Descuento: 1000, IvaPct: 19}, {Codigo: "X", Nombre: "Exento", Cantidad: 1, Precio: 100, IvaPct: 0}},
		Pagos:   []Pago{{Medio: "efectivo", Valor: 50000}, {Medio: "transferencia", Valor: 39250}}}
	res, err := a.Emitir(ctx, cr, doc)
	if err != nil || res.Numero != "SETP990000550" || res.CUFE != "abc123" || res.Total != 89250 || res.QR != "https://qr" || !res.Validada {
		t.Fatalf("emitir: %+v %v", res, err)
	}
	if logins.Load() != 2 {
		t.Errorf("el 401 debía renovar el token una vez: %d logins", logins.Load())
	}
	it := ultimo["items"].([]any)[0].(map[string]any)
	if it["price"] != "25000.00" || it["discount_amount"] != "1000.00" || it["quantity"] != "3" {
		t.Errorf("ítem: %v", it)
	}
	ex := ultimo["items"].([]any)[1].(map[string]any)["taxes"].([]any)[0].(map[string]any)
	if ex["is_excluded"] != true {
		t.Errorf("IVA 0 va excluido: %v", ex)
	}
	pg := ultimo["payment_details"].([]any)
	if pg[1].(map[string]any)["payment_method_code"] != "47" || ultimo["customer"].(map[string]any)["company"] != "Ferretería" {
		t.Errorf("pagos o cliente: %v", ultimo)
	}

	doc.Referencia = "F-409"
	if _, err := a.Emitir(ctx, cr, doc); !errors.Is(err, ErrPendiente) {
		t.Errorf("409: %v", err)
	}
	doc.Referencia = "F-422"
	var rech *ErrRechazo
	if _, err := a.Emitir(ctx, cr, doc); !errors.As(err, &rech) || rech.Mensaje != "Documento inválido" || rech.Errores["customer.identification"] != "requerido" {
		t.Errorf("422: %v", err)
	}
	pdf, err := a.Descargar(ctx, cr, Factura, "SETP990000550", "pdf")
	if err != nil || string(pdf) != "%PDF-1.4" {
		t.Errorf("pdf: %q %v", pdf, err)
	}

	nc := Cuerpo(Documento{Tipo: NotaCredito, Referencia: "NC-1", FacturaNumero: "SETP1", Concepto: 1})
	if nc["bill_number"] != "SETP1" || nc["correction_concept_code"] != "1" || nc["customization_id"] != "20" {
		t.Errorf("nota crédito: %v", nc)
	}
	cred := Cuerpo(Documento{Tipo: Factura, Pagos: []Pago{{Credito: true, Valor: 10, Vence: "2027-01-30"}}})
	p := cred["payment_details"].([]map[string]any)[0]
	if p["payment_form"] != "2" || p["due_date"] != "2027-01-30" {
		t.Errorf("crédito: %v", p)
	}
}

// El documento soporte lleva al vendedor como "provider" (sin tributo ni
// responsabilidades), la tasa de descuento y las retenciones por línea.
func TestCuerpoDocumentoSoporte(t *testing.T) {
	d := Documento{
		Tipo: DocumentoSoporte, Referencia: "DS-1", RangoID: 11,
		Cliente: Cliente{TipoDocumento: "13", Numero: "12345678", RazonSocial: "Pedro Pérez", Direccion: "Vereda", Municipio: "52001",
			Tributo: "ZZ", Responsabilidades: []string{"R-99-PN"}},
		Lineas: []Linea{{Codigo: "M-1", Nombre: "Martillo", Unidad: "94", Cantidad: 3, Precio: 20000, IvaPct: 0,
			Retenciones: []Retencion{{Codigo: ReteRenta, Tarifa: 250}}}},
		Pagos: []Pago{{Medio: "efectivo", Valor: 60000}},
	}
	c := Cuerpo(d)
	if _, ok := c["customer"]; ok {
		t.Fatal("un documento soporte no lleva customer")
	}
	if _, ok := c["send_email"]; ok {
		t.Fatal("un documento soporte no lleva send_email")
	}
	p := c["provider"].(map[string]any)
	if p["names"] != "Pedro Pérez" || p["identification"] != "12345678" || p["tribute_code"] != nil || p["responsibilities"] != nil {
		t.Fatalf("provider = %v", p)
	}
	it := c["items"].([]map[string]any)[0]
	rets := it["withholding_taxes"].([]map[string]any)
	if it["discount_rate"] != "0.00" || rets[0]["code"] != "06" || rets[0]["rate"] != "2.50" {
		t.Fatalf("item = %v", it)
	}
	n := Cuerpo(Documento{Tipo: NotaAjuste, Referencia: "NA-1", FacturaNumero: "SEDS1", Concepto: 2, Cliente: d.Cliente})
	if n["support_document_number"] != "SEDS1" || n["correction_concept_code"] != "2" || n["bill_number"] != nil {
		t.Fatalf("nota de ajuste = %v", n)
	}
	if rutaDe(DocumentoSoporte) != "/v2/support-documents" || rutaDe(NotaAjuste) != "/v2/adjustment-notes" {
		t.Fatal("rutas de compras")
	}
}

func TestTarifa(t *testing.T) {
	for c, s := range map[int32]string{250: "2.50", 1100: "11.00", 7: "0.07", 10000: "100.00"} {
		if tarifa(c) != s {
			t.Fatalf("tarifa(%d) = %s", c, tarifa(c))
		}
	}
}
