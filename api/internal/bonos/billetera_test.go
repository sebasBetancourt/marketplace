package bonos

import (
	"testing"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

func p(v int64) *int64 { return &v }

func TestElegirReglas(t *testing.T) {
	reglas := []ReglaVigente{
		{ID: 1, Alcance: db.AlcanceBonoCatalogo, CantidadMinima: 12, PorcentajeBP: 300},
		{ID: 2, Alcance: db.AlcanceBonoCategoria, CategoriaID: p(10), CantidadMinima: 6, PorcentajeBP: 500},
		{ID: 3, Alcance: db.AlcanceBonoProducto, ProductoID: p(100), CantidadMinima: 12, PorcentajeBP: 1500},
		{ID: 4, Alcance: db.AlcanceBonoProducto, ProductoID: p(100), CantidadMinima: 24, PorcentajeBP: 2000},
	}
	casos := []struct {
		nombre              string
		linea               Linea
		aplicada, siguiente int64 // 0 = ninguna
	}{
		{"producto con 12 gana la de producto", Linea{ProductoID: 100, CategoriaID: p(11), PadreID: p(10), Cantidad: 12}, 3, 0},
		{"producto con 24: la más específica y de mayor %", Linea{ProductoID: 100, Cantidad: 24}, 4, 0},
		{"producto con 8: aplica la categoría por el padre", Linea{ProductoID: 100, CategoriaID: p(11), PadreID: p(10), Cantidad: 8}, 2, 0},
		{"producto con 3: ninguna, la siguiente es la de menor mínimo", Linea{ProductoID: 100, CategoriaID: p(10), Cantidad: 3}, 0, 2},
		{"otro producto sin categoría con 12: catálogo", Linea{ProductoID: 200, Cantidad: 12}, 1, 0},
		{"otro producto con 1: siguiente catálogo", Linea{ProductoID: 200, Cantidad: 1}, 0, 1},
	}
	for _, c := range casos {
		r := ElegirReglas([]Linea{c.linea}, reglas)[0]
		var a, s int64
		if r.Aplicada != nil {
			a = r.Aplicada.ID
		}
		if r.Siguiente != nil {
			s = r.Siguiente.ID
		}
		if a != c.aplicada || s != c.siguiente {
			t.Errorf("%s: aplicada=%d siguiente=%d, se esperaba %d y %d", c.nombre, a, s, c.aplicada, c.siguiente)
		}
	}
}

func TestBonoDeLinea(t *testing.T) {
	// 12 × 25.000 = 300.000 × 15 % = 45.000
	if got := BonoDeLinea(25000, 12, 1500); got != 45000 {
		t.Fatalf("got %d", got)
	}
	// Redondea hacia abajo: 3 × 333 = 999 × 12,5 % = 124,875 → 124
	if got := BonoDeLinea(333, 3, 1250); got != 124 {
		t.Fatalf("got %d", got)
	}
}

func TestCalcularGanado(t *testing.T) {
	lineas := []LineaGanada{
		{ReglaID: 7, BP: 1000, Precio: 20000, Cant: 10}, // 200.000
		{ReglaID: 7, BP: 1000, Precio: 10000, Cant: 5},  //  50.000
	}
	// Total del subpedido 300.000 (hay 50.000 en líneas sin bono). Sin descuento: 10 % de 250.000.
	if got := CalcularGanado(lineas, 300000, 0)[7]; got != 25000 {
		t.Fatalf("sin descuento: %d", got)
	}
	// Con 30.000 de bono usado (10 % del total), la base baja 10 %: 22.500.
	if got := CalcularGanado(lineas, 300000, 30000)[7]; got != 22500 {
		t.Fatalf("con descuento: %d", got)
	}
	// Descuento mayor al total: no gana nada.
	if got := CalcularGanado(lineas, 300000, 999999)[7]; got != 0 {
		t.Fatalf("descuento total: %d", got)
	}
}

func TestEscalones(t *testing.T) {
	prod, cat := int64(7), int64(3)
	reglas := []ReglaVigente{
		{ID: 1, Alcance: db.AlcanceBonoCatalogo, CantidadMinima: 6, PorcentajeBP: 300},
		{ID: 2, Alcance: db.AlcanceBonoCategoria, CategoriaID: &cat, CantidadMinima: 12, PorcentajeBP: 1000},
		{ID: 3, Alcance: db.AlcanceBonoProducto, ProductoID: &prod, CantidadMinima: 24, PorcentajeBP: 800},
	}
	got := Escalones(Linea{ProductoID: prod, CategoriaID: &cat}, reglas)
	// 6 → 3 %, 12 → 10 % (categoría), 24 → 8 % (producto gana por específico aunque sea menor).
	want := []int32{6, 300, 12, 1000, 24, 800}
	if len(got) != 3 {
		t.Fatalf("escalones = %+v", got)
	}
	for i, e := range got {
		if e.CantidadMinima != want[i*2] || e.PorcentajeBP != want[i*2+1] {
			t.Errorf("escalón %d = %+v", i, e)
		}
	}
	if e := Escalones(Linea{ProductoID: 99}, reglas[1:]); len(e) != 0 {
		t.Errorf("producto sin reglas: %+v", e)
	}
}
