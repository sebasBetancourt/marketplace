package cartera

import (
	"testing"
	"time"
)

func plazo(v int32) *int32 { return &v }

func TestResolverVenta(t *testing.T) {
	credito30 := Condicion{FormaPago: Credito, PlazoDias: 30}
	contado := Condicion{FormaPago: Contado, PlazoDias: 30} // 30 = el de la sucursal

	casos := []struct {
		nombre string
		cond   Condicion
		forma  string
		plazo  *int32
		want   Venta
		campo  string
	}{
		{"sin elegir: la condición a crédito", credito30, "", nil, Venta{Credito, 30}, ""},
		{"sin elegir: la condición de contado", contado, "", nil, Venta{Contado, 0}, ""},
		{"elige crédito sin plazo: el de la sucursal", contado, Credito, nil, Venta{Credito, 30}, ""},
		{"elige crédito con plazo", credito30, Credito, plazo(15), Venta{Credito, 15}, ""},
		{"elige contado aunque tenga crédito", credito30, Contado, plazo(15), Venta{Contado, 0}, ""},
		{"plazo fuera de rango", credito30, Credito, plazo(0), Venta{}, "plazo_dias"},
		{"forma inválida", credito30, "fiado", nil, Venta{}, "forma_pago"},
	}
	for _, c := range casos {
		got, err := ResolverVenta(c.cond, c.forma, c.plazo)
		if c.campo != "" {
			if err == nil {
				t.Errorf("%s: debería fallar", c.nombre)
			}
			continue
		}
		if err != nil || got != c.want {
			t.Errorf("%s: %+v %v", c.nombre, got, err)
		}
	}
}

func TestEstadoCuenta(t *testing.T) {
	hoy := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)
	ayer, manana := hoy.AddDate(0, 0, -1), hoy.AddDate(0, 0, 1)
	casos := []struct {
		anulada bool
		saldo   int64
		vence   *time.Time
		want    string
	}{
		{true, 100, &ayer, "anulada"},
		{false, 0, &ayer, "pagada"},
		{false, 100, nil, "por_entregar"},
		{false, 100, &ayer, "vencida"},
		{false, 100, &hoy, "al_dia"}, // vence hoy: todavía al día
		{false, 100, &manana, "al_dia"},
	}
	for _, c := range casos {
		if got := EstadoCuenta(c.anulada, c.saldo, c.vence, hoy); got != c.want {
			t.Errorf("%+v → %s, esperado %s", c, got, c.want)
		}
	}
}

func TestHoyEsFechaDeColombia(t *testing.T) {
	h := Hoy()
	if h.Hour() != 0 || h.Location() != time.UTC {
		t.Errorf("Hoy() debe ser una fecha sin hora: %v", h)
	}
	bogota, err := time.LoadLocation("America/Bogota")
	if err != nil {
		t.Fatal(err)
	}
	y, m, d := time.Now().In(bogota).Date()
	if h.Year() != y || h.Month() != m || h.Day() != d {
		t.Errorf("Hoy() = %v, en Bogotá es %d-%d-%d", h, y, m, d)
	}
}
