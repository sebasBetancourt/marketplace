package mostrador

import "testing"

// Devolver una línea por partes suma exactamente su total.
func TestProporcionSumaElTotal(t *testing.T) {
	for _, c := range []struct {
		total  int64
		de     int32
		partes []int32
	}{
		{29750, 3, []int32{1, 1, 1}},
		{100000, 7, []int32{2, 3, 2}},
		{1, 3, []int32{1, 2}},
		{89250, 12, []int32{5, 5, 1, 1}},
	} {
		suma, devuelto := int64(0), int32(0)
		for _, p := range c.partes {
			suma += proporcion(c.total, devuelto+p, c.de) - proporcion(c.total, devuelto, c.de)
			devuelto += p
		}
		if suma != c.total {
			t.Errorf("%d en %v de %d: suma %d", c.total, c.partes, c.de, suma)
		}
	}
	if got := proporcion(29750, 1, 3); got != 9917 {
		t.Errorf("un tercio de 29.750 = %d, esperado 9.917", got)
	}
}
