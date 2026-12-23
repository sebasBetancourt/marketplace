// Package mora: intereses de mora y pérdida de bonos por mora (fase 10,
// docs/plan-fase10-mora-entrega.md).
//
// Una tarea recalcula cada hora una propuesta abierta por cuenta vencida
// (D4); nada se cobra hasta que alguien la aprueba (D5). Los intereses son
// simples: nunca corren sobre intereses anteriores. Todo arranca apagado
// (tasa 0 y 0 días para perder el bono).
package mora

import (
	"math"
	"time"
)

// Movimiento: un cambio del saldo base de la cuenta en un día (abono,
// aplicación de saldo a favor, nota crédito o débito; nunca intereses).
type Movimiento struct {
	Dia   time.Time
	Monto int64
}

// Intereses calcula los intereses simples de una cuenta entre desde y hasta
// (ambos incluidos) a una tasa mensual en centésimas de punto (200 = 2 %).
// El interés de cada día es saldo del día × tasa / 30, con el saldo al final
// de ese día (un pago ese día ya cuenta); se suman sin redondear y el total se
// redondea al peso, a la mitad hacia arriba (D3).
func Intereses(total int64, movs []Movimiento, desde, hasta time.Time, tasa int32) (valor int64, dias int32) {
	if tasa <= 0 || hasta.Before(desde) {
		return 0, 0
	}
	var acumulado int64 // suma de los saldos diarios
	saldo := total
	i := 0
	for d := desde; !d.After(hasta); d = d.AddDate(0, 0, 1) {
		for i < len(movs) && !movs[i].Dia.After(d) {
			saldo += movs[i].Monto
			i++
		}
		if saldo > 0 {
			acumulado += saldo
		}
		dias++
	}
	// acumulado × tasa / (10.000 × 30), a la mitad hacia arriba.
	return (acumulado*int64(tasa) + 150_000) / 300_000, dias
}

// UsuraMensual: la tasa mensual equivalente a una efectiva anual, las dos en
// centésimas de punto, redondeada hacia abajo: (1 + EA)^(1/12) − 1.
func UsuraMensual(ea int32) int32 {
	return int32(math.Floor((math.Pow(1+float64(ea)/10_000, 1.0/12) - 1) * 10_000))
}

// TasaEfectiva: la configurada, pero nunca por encima de la usura vigente (D2).
func TasaEfectiva(configurada, usuraMensual int32) int32 {
	return min(configurada, usuraMensual)
}

// Desde: el primer día que corre interés para una cuenta. El día siguiente al
// vencimiento; después de lo ya aprobado o descartado; y, para la cartera
// inicial importada, desde que entró a S.T.A.R (D3).
func Desde(venceEn time.Time, ultimoHasta *time.Time, saldoInicial bool, creada time.Time) time.Time {
	d := venceEn.AddDate(0, 0, 1)
	if ultimoHasta != nil && !ultimoHasta.Before(d) {
		d = ultimoHasta.AddDate(0, 0, 1)
	}
	if saldoInicial && creada.After(d) {
		d = creada
	}
	return d
}
