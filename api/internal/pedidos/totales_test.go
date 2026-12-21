package pedidos

import "testing"

func precio(v int64) *int64 { return &v }

func TestTotalesSinBono(t *testing.T) {
	got := CalcularTotales([]LineaTotal{
		{Precio: precio(25000), Cantidad: 2, IvaPct: 19}, // 50.000 + 9.500
		{Precio: precio(10000), Cantidad: 3, IvaPct: 0},  // 30.000
		{Precio: precio(1999), Cantidad: 1, IvaPct: 5},   // 1.999 + 99,95 → 100
	}, 0)
	want := Totales{Subtotal: 81999, Descuento: 0, IVA: 9600, Total: 91599, Completo: true}
	if !iguales(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestTotalesConBono(t *testing.T) {
	// Bono de 10.000 sobre 80.000: 50.000 → 6.250 y 30.000 → 3.750.
	got := CalcularTotales([]LineaTotal{
		{Precio: precio(25000), Cantidad: 2, IvaPct: 19},
		{Precio: precio(10000), Cantidad: 3, IvaPct: 0},
	}, 10000)
	// IVA = 19 % de 43.750 = 8.312,5 → 8.313.
	want := Totales{Subtotal: 80000, Descuento: 10000, IVA: 8313, Total: 78313, Completo: true}
	if !iguales(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestRepartoExacto(t *testing.T) {
	// 100 entre tres partes iguales: 34 + 33 + 33, siempre suma el descuento.
	partes := repartir([]int64{1000, 1000, 1000}, 100, 3000)
	suma := partes[0] + partes[1] + partes[2]
	if suma != 100 || partes[0] != 34 || partes[1] != 33 || partes[2] != 33 {
		t.Errorf("reparto = %v (suma %d)", partes, suma)
	}
	// Con residuos distintos, el peso extra va al mayor residuo.
	partes = repartir([]int64{1, 2}, 2, 3) // 0,67 y 1,33 → 1 y 1
	if partes[0] != 1 || partes[1] != 1 {
		t.Errorf("reparto = %v", partes)
	}
}

func TestBonoMayorQueSubtotal(t *testing.T) {
	got := CalcularTotales([]LineaTotal{{Precio: precio(1000), Cantidad: 1, IvaPct: 19}}, 5000)
	want := Totales{Subtotal: 1000, Descuento: 1000, IVA: 0, Total: 0, Completo: true}
	if !iguales(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestTotalesIncompletos(t *testing.T) {
	got := CalcularTotales([]LineaTotal{
		{Precio: precio(1000), Cantidad: 1, IvaPct: 19},
		{Precio: nil, Cantidad: 5, IvaPct: 19},
	}, 0)
	if got.Completo || got.Subtotal != 1000 || got.Total != 1190 || got.Lineas[1] != (TotalLinea{}) {
		t.Errorf("got %+v", got)
	}
	if v := CalcularTotales(nil, 500); v.Total != 0 || v.Descuento != 0 {
		t.Errorf("vacío: %+v", v)
	}
}

func TestValoresGrandes(t *testing.T) {
	// Precio máximo (1.000.000.000) × cantidad máxima (100.000) no desborda.
	got := CalcularTotales([]LineaTotal{
		{Precio: precio(1_000_000_000), Cantidad: 100_000, IvaPct: 19},
		{Precio: precio(1), Cantidad: 1, IvaPct: 0},
	}, 99_999_999_999_999)
	if got.Subtotal != 100_000_000_000_001 || got.Descuento != 99_999_999_999_999 {
		t.Errorf("got %+v", got)
	}
	if got.Total != got.Subtotal-got.Descuento+got.IVA {
		t.Errorf("total inconsistente: %+v", got)
	}
}

// iguales compara los totales sin el detalle por línea.
func iguales(a, b Totales) bool {
	return a.Subtotal == b.Subtotal && a.Descuento == b.Descuento && a.IVA == b.IVA && a.Total == b.Total &&
		a.Completo == b.Completo
}

func TestLineasSumanLosTotales(t *testing.T) {
	// Tres líneas con IVA distinto y un bono que no reparte exacto.
	got := CalcularTotales([]LineaTotal{
		{Precio: precio(33333), Cantidad: 1, IvaPct: 19},
		{Precio: precio(10001), Cantidad: 3, IvaPct: 5},
		{Precio: precio(777), Cantidad: 7, IvaPct: 0},
	}, 10000)
	var valor, descuento, iva, total int64
	for _, l := range got.Lineas {
		if l.Base != l.Valor-l.Descuento || l.Total != l.Base+l.IVA {
			t.Errorf("línea inconsistente: %+v", l)
		}
		valor += l.Valor
		descuento += l.Descuento
		iva += l.IVA
		total += l.Total
	}
	if valor != got.Subtotal || descuento != got.Descuento || iva != got.IVA || total != got.Total {
		t.Errorf("las líneas (%d %d %d %d) no suman los totales %+v", valor, descuento, iva, total, got)
	}
	// 10.000 repartidos en proporción: 33.333, 30.003 y 5.439 de 68.775.
	if got.Lineas[0].Descuento != 4847 || got.Lineas[1].Descuento != 4362 || got.Lineas[2].Descuento != 791 {
		t.Errorf("reparto por línea: %+v", got.Lineas)
	}
}
