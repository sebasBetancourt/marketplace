// Package fecha da el día en Colombia, sin depender de la zona del servidor.
// Cartera, caja y despachos fechan con él (vencimientos, pagos, movimientos).
package fecha

import (
	"time"
	_ "time/tzdata" // la zona de Colombia viene en el binario
)

var bogota = func() *time.Location {
	loc, err := time.LoadLocation("America/Bogota")
	if err != nil {
		panic(err) // time/tzdata viene en el binario
	}
	return loc
}()

// Hoy: la fecha en Colombia.
func Hoy() time.Time { return Dia(time.Now()) }

// Dia: el día en Colombia de un instante, como fecha sin hora (medianoche UTC).
func Dia(t time.Time) time.Time {
	y, m, d := t.In(bogota).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}
