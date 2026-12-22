package caja

import "testing"

func TestPesos(t *testing.T) {
	casos := map[int64]string{0: "$ 0", 950: "$ 950", 1000: "$ 1.000", 1234567: "$ 1.234.567", -25000: "-$ 25.000"}
	for v, want := range casos {
		if got := Pesos(v); got != want {
			t.Errorf("Pesos(%d) = %q, esperado %q", v, got, want)
		}
	}
}

func TestValidarPagos(t *testing.T) {
	cuenta := int64(7)
	efectivo := func(v int64) Pago { return Pago{Medio: Efectivo, Valor: v} }
	transf := func(v int64) Pago { return Pago{Medio: Transferencia, CuentaBancariaID: &cuenta, Valor: v} }
	casos := []struct {
		nombre string
		pagos  []Pago
		total  int64
		ok     bool
	}{
		{"efectivo exacto", []Pago{efectivo(50000)}, 50000, true},
		{"transferencia exacta", []Pago{transf(50000)}, 50000, true},
		{"dos medios que suman el total", []Pago{efectivo(20000), transf(30000)}, 50000, true},
		{"nada que cobrar y sin pagos", nil, 0, true},
		{"sin pagos", nil, 50000, false},
		{"no suman el total", []Pago{efectivo(20000), transf(20000)}, 50000, false},
		{"dos en efectivo", []Pago{efectivo(20000), efectivo(30000)}, 50000, false},
		{"tres pagos", []Pago{efectivo(1), transf(1), efectivo(1)}, 3, false},
		{"transferencia sin cuenta", []Pago{{Medio: Transferencia, Valor: 50000}}, 50000, false},
		{"efectivo con cuenta", []Pago{{Medio: Efectivo, CuentaBancariaID: &cuenta, Valor: 50000}}, 50000, false},
		{"medio desconocido", []Pago{{Medio: "cheque", Valor: 50000}}, 50000, false},
		{"pago en cero", []Pago{efectivo(0), transf(50000)}, 50000, false},
		{"pagos sin nada que cobrar", []Pago{efectivo(1)}, 0, false},
	}
	for _, c := range casos {
		err := ValidarPagos(c.pagos, c.total)
		if (err == nil) != c.ok {
			t.Errorf("%s: error = %v, esperaba ok = %v", c.nombre, err, c.ok)
		}
	}
}
