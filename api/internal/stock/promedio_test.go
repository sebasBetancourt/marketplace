package stock

import "testing"

func TestPromedioPonderado(t *testing.T) {
	prom := int64(800)
	got := promedioPonderado(5, &prom, 10, 1000)
	if got != 933 {
		t.Fatalf("promedio = %d, quería 933", got)
	}
	if promedioPonderado(0, nil, 10, 1000) != 1000 {
		t.Fatal("sin stock previo el promedio es el costo de la entrada")
	}
}
