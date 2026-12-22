package facturacion

import "testing"

func TestRetener(t *testing.T) {
	l := linea{Precio: 20000, Cantidad: 3, IvaPct: 19}
	l.calcular() // base 60.000, IVA 11.400
	l.retener([]Retencion{{Codigo: "06", Tarifa: 250}, {Codigo: "05", Tarifa: 1500}, {Codigo: "07", Tarifa: 97}})
	// 2,5 % de 60.000 = 1.500; 15 % de 11.400 = 1.710; 0,97 % de 60.000 = 582
	if l.Retenciones != 1500+1710+582 {
		t.Fatalf("retenciones = %d", l.Retenciones)
	}
	l.retener(nil)
	if l.Retenciones != 0 {
		t.Fatal("sin retenciones")
	}
}

func TestValidarRetenciones(t *testing.T) {
	casos := []struct {
		rs []Retencion
		ok bool
	}{
		{nil, true},
		{[]Retencion{{"06", 250}, {"05", 1500}, {"07", 97}}, true},
		{[]Retencion{{"06", 250}, {"06", 100}}, false},
		{[]Retencion{{"08", 100}}, false},
		{[]Retencion{{"06", 0}}, false},
		{[]Retencion{{"06", 10001}}, false},
	}
	for i, c := range casos {
		if err := validarRetenciones(c.rs); (err == nil) != c.ok {
			t.Fatalf("caso %d: %v", i, err)
		}
	}
}
