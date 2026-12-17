package documento

import (
	"slices"
	"strings"
	"testing"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

func entero(v int) *int { return &v }

// NIT públicos de entidades conocidas, con su DV publicado.
func TestDigitoVerificacion(t *testing.T) {
	casos := []struct {
		nit string
		dv  int
	}{
		{"800197268", 4}, // DIAN
		{"899999068", 1}, // Ecopetrol
		{"890903938", 8}, // Bancolombia
		{"890900608", 9}, // Almacenes Éxito
		{"860034313", 7}, // Davivienda
		{"899999094", 1}, // Gobernación de Cundinamarca
	}
	for _, c := range casos {
		dv, ok := DigitoVerificacion(c.nit)
		if !ok || dv != c.dv {
			t.Errorf("DV de %s = %d (ok=%v), esperado %d", c.nit, dv, ok, c.dv)
		}
	}
	for _, malo := range []string{"", "12a45", "1234567890123456"} {
		if _, ok := DigitoVerificacion(malo); ok {
			t.Errorf("DV de %q debería fallar", malo)
		}
	}
}

func campoDe(err error) string {
	if v, ok := validacion.Como(err); ok {
		return v.Campo
	}
	return ""
}

func TestNormalizarNIT(t *testing.T) {
	casos := []struct {
		texto string
		dv    *int
		num   string
		dvEsp int
	}{
		{"800197268", nil, "800197268", 4},
		{"800.197.268", nil, "800197268", 4},
		{" 800 197 268 ", nil, "800197268", 4},
		{"800197268-4", nil, "800197268", 4},
		{"800.197.268-4", entero(4), "800197268", 4},
		{"0800197268", nil, "800197268", 4},
	}
	for _, c := range casos {
		d, err := Normalizar(NIT, c.texto, c.dv, "numero")
		if err != nil {
			t.Fatalf("%q: %v", c.texto, err)
		}
		if d.Numero != c.num || d.DV == nil || *d.DV != c.dvEsp {
			t.Errorf("%q → %+v", c.texto, d)
		}
		if d.Texto() != c.num+"-4" {
			t.Errorf("Texto() = %s", d.Texto())
		}
	}
}

func TestNormalizarErrores(t *testing.T) {
	casos := []struct {
		nombre string
		tipo   Tipo
		texto  string
		dv     *int
		campo  string
		texto2 string // parte del mensaje
	}{
		{"DV escrito que no coincide", NIT, "800197268", entero(5), "dv", "es 4"},
		{"DV pegado que no coincide", NIT, "800197268-3", nil, "dv", "es 4"},
		{"DV pegado y escrito distintos", NIT, "800197268-4", entero(5), "dv", "guion"},
		{"DV de dos dígitos", NIT, "800197268-45", nil, "numero", "un solo dígito"},
		{"NIT con letras", NIT, "80019A268", nil, "numero", "solo números"},
		{"NIT corto", NIT, "12345", nil, "numero", "entre 6 y 15"},
		{"vacío", Cedula, "  ", nil, "numero", "Escribe"},
		{"DV en cédula", Cedula, "1085123456", entero(3), "dv", "solo aplica al NIT"},
		{"tipo inválido", Tipo("99"), "123456", nil, "tipo_documento", "tipo de documento"},
		{"pasaporte con símbolos", Pasaporte, "AB#123", nil, "numero", "letras y números"},
	}
	for _, c := range casos {
		_, err := Normalizar(c.tipo, c.texto, c.dv, "numero")
		if err == nil {
			t.Errorf("%s: debería fallar", c.nombre)
			continue
		}
		if campoDe(err) != c.campo || !strings.Contains(err.Error(), c.texto2) {
			t.Errorf("%s: %v (campo %q)", c.nombre, err, campoDe(err))
		}
	}
}

func TestNormalizarOtrosTipos(t *testing.T) {
	d, err := Normalizar(Cedula, "1.085.123.456", nil, "numero")
	if err != nil || d.Numero != "1085123456" || d.DV != nil {
		t.Errorf("cédula: %+v %v", d, err)
	}
	d, err = Normalizar(Pasaporte, " ab-123456 ", nil, "numero")
	if err != nil || d.Numero != "AB123456" {
		t.Errorf("pasaporte: %+v %v", d, err)
	}
}

func TestResponsabilidades(t *testing.T) {
	r, err := NormalizarResponsabilidades([]string{" o-23", "O-13", "O-13", ""})
	if err != nil || !slices.Equal(r, []string{"O-13", "O-23"}) {
		t.Errorf("ordenar y quitar repetidos: %v %v", r, err)
	}
	if r, _ := NormalizarResponsabilidades(nil); !slices.Equal(r, []string{"R-99-PN"}) {
		t.Errorf("vacío = no aplica: %v", r)
	}
	if _, err := NormalizarResponsabilidades([]string{"R-99-PN", "O-13"}); err == nil {
		t.Error("R-99-PN no se combina")
	}
	if _, err := NormalizarResponsabilidades([]string{"O-99"}); err == nil {
		t.Error("código desconocido")
	}
}

func TestLeerUbicacion(t *testing.T) {
	pasto := Ubicacion{Latitud: 1.213611, Longitud: -77.281111}
	validos := []string{
		"1.213611, -77.281111",
		"1.213611,-77.281111",
		"https://www.google.com/maps/@1.213611,-77.281111,17z",
		"https://www.google.com/maps/place/Pasto/@1.2,-77.2,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d1.213611!4d-77.281111",
		"https://maps.google.com/?q=1.213611,-77.281111",
		"https://www.google.com/maps/search/?api=1&query=1.213611%2C-77.281111",
		"https://www.google.com.co/maps/@1.213611,-77.281111,18z",
	}
	for _, v := range validos {
		u, err := LeerUbicacion(v)
		if err != nil || u != pasto {
			t.Errorf("%s → %+v %v", v, u, err)
		}
	}
	errores := map[string]string{
		"":                                    "Pega",
		"https://maps.app.goo.gl/abc123":      "enlace corto",
		"https://example.com/@1.21,-77.28":    "no es de Google Maps",
		"-77.281111, 1.213611":                "al revés",
		"40.4168, -3.7038":                    "fuera de Colombia",
		"https://www.google.com/maps/place/x": "No encontramos",
		"calle 18 # 25-30":                    "Pega un enlace",
	}
	for texto, msg := range errores {
		_, err := LeerUbicacion(texto)
		if err == nil || !strings.Contains(err.Error(), msg) || campoDe(err) != "ubicacion" {
			t.Errorf("%q: %v", texto, err)
		}
	}
	if got := pasto.EnlaceMaps(); got != "https://www.google.com/maps/search/?api=1&query=1.213611,-77.281111" {
		t.Errorf("EnlaceMaps = %s", got)
	}
}
