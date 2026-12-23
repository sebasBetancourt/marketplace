package mora

import (
	"testing"
	"time"
)

func dia(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestIntereses(t *testing.T) {
	// $ 1.000.000 vencida 10 días al 2 % mensual: 10 × 666,67 = $ 6.667 (no 6.670).
	if v, d := Intereses(1_000_000, nil, dia("2026-12-02"), dia("2026-12-11"), 200); v != 6_667 || d != 10 {
		t.Fatalf("simple: %d en %d días", v, d)
	}
	// Abono de $ 500.000 el quinto día: 4 días sobre 1.000.000 y 6 sobre 500.000.
	movs := []Movimiento{{Dia: dia("2026-12-06"), Monto: -500_000}}
	if v, _ := Intereses(1_000_000, movs, dia("2026-12-02"), dia("2026-12-11"), 200); v != 4_667 { // (4 × 1.000.000 + 6 × 500.000) × 2 % / 30 = 4.666,67
		t.Fatalf("con abono: %d", v)
	}
	// Pagada del todo: no corre más.
	movs = []Movimiento{{Dia: dia("2026-12-03"), Monto: -1_000_000}}
	if v, _ := Intereses(1_000_000, movs, dia("2026-12-02"), dia("2026-12-11"), 200); v != (1_000_000*200+150_000)/300_000 {
		t.Fatalf("pagada: %d", v)
	}
	// Un movimiento anterior al periodo ya cuenta en el saldo inicial.
	movs = []Movimiento{{Dia: dia("2026-11-20"), Monto: -400_000}}
	if v, _ := Intereses(1_000_000, movs, dia("2026-12-02"), dia("2026-12-11"), 300); v != (10*600_000*300+150_000)/300_000 {
		t.Fatalf("movimiento previo: %d", v)
	}
	if v, d := Intereses(1_000_000, nil, dia("2026-12-11"), dia("2026-12-02"), 200); v != 0 || d != 0 {
		t.Fatal("periodo vacío")
	}
	if v, _ := Intereses(1_000_000, nil, dia("2026-12-02"), dia("2026-12-11"), 0); v != 0 {
		t.Fatal("sin tasa")
	}
}

func TestUsura(t *testing.T) {
	// 25,02 % EA → 1,878 % mensual: redondeado hacia abajo, 1,87 %.
	if m := UsuraMensual(2502); m != 187 {
		t.Fatalf("usura mensual: %d", m)
	}
	if TasaEfectiva(300, 187) != 187 || TasaEfectiva(150, 187) != 150 {
		t.Fatal("tasa efectiva")
	}
}

func TestDesde(t *testing.T) {
	vence := dia("2026-12-01")
	if d := Desde(vence, nil, false, dia("2026-10-01")); !d.Equal(dia("2026-12-02")) {
		t.Fatalf("día siguiente al vencimiento: %s", d)
	}
	u := dia("2026-12-10")
	if d := Desde(vence, &u, false, dia("2026-10-01")); !d.Equal(dia("2026-12-11")) {
		t.Fatalf("después de lo aprobado: %s", d)
	}
	if d := Desde(vence, nil, true, dia("2026-12-15")); !d.Equal(dia("2026-12-15")) {
		t.Fatalf("cartera inicial: %s", d)
	}
}
