package pedidos

import (
	"math/big"
	"sort"
)

// Totales de un subpedido (docs/plan-fase3-cartera.md, D6). Es la única regla:
// el panel y la tienda muestran lo que calcula la API, y al confirmar a crédito
// se congela en la cuenta por cobrar.
//
//   - subtotal: suma de precio × cantidad (sin IVA) de las líneas con precio.
//   - descuento: el bono, como descuento comercial antes del IVA (nunca más que
//     el subtotal), repartido en proporción al valor de cada línea. Los pesos
//     que no reparten exacto van a las líneas con mayor residuo, para que la
//     suma dé exactamente el descuento.
//   - IVA: por línea, sobre el valor ya descontado, redondeado al peso (medio
//     peso hacia arriba).
//   - total = subtotal − descuento + IVA.
type Totales struct {
	Subtotal  int64 `json:"subtotal"`
	Descuento int64 `json:"descuento"`
	IVA       int64 `json:"iva"`
	Total     int64 `json:"total"`
	// false si alguna línea no tiene precio todavía (a convenir): los totales
	// cuentan solo las que tienen.
	Completo bool `json:"completo"`
	// Detalle por línea, en el mismo orden (la guía de despacho lo congela). Las
	// líneas sin precio van en cero. No sale en las respuestas del pedido.
	Lineas []TotalLinea `json:"-"`
}

// TotalLinea: el valor de una línea, el descuento que le tocó del reparto, la
// base (valor − descuento), su IVA y su total (base + IVA).
type TotalLinea struct {
	Valor     int64 `json:"valor"`
	Descuento int64 `json:"descuento"`
	Base      int64 `json:"base"`
	IVA       int64 `json:"iva"`
	Total     int64 `json:"total"`
}

type LineaTotal struct {
	Precio   *int64 // sin IVA; nil = sin precio todavía
	Cantidad int32
	IvaPct   int16
}

func CalcularTotales(lineas []LineaTotal, bono int64) Totales {
	t := Totales{Completo: true}
	valores := make([]int64, len(lineas))
	for i, l := range lineas {
		if l.Precio == nil {
			t.Completo = false
			continue
		}
		valores[i] = *l.Precio * int64(l.Cantidad)
		t.Subtotal += valores[i]
	}
	t.Descuento = max(0, min(bono, t.Subtotal))
	descuentos := repartir(valores, t.Descuento, t.Subtotal)
	t.Lineas = make([]TotalLinea, len(lineas))
	for i, l := range lineas {
		if l.Precio == nil {
			continue
		}
		base := valores[i] - descuentos[i]
		iva := ivaRedondeado(base, l.IvaPct)
		t.Lineas[i] = TotalLinea{Valor: valores[i], Descuento: descuentos[i], Base: base, IVA: iva, Total: base + iva}
		t.IVA += iva
	}
	t.Total = t.Subtotal - t.Descuento + t.IVA
	return t
}

// repartir divide monto en proporción a valores (que suman total), con el
// método del mayor residuo. Usa big.Int: valor × monto puede pasar de int64.
func repartir(valores []int64, monto, total int64) []int64 {
	partes := make([]int64, len(valores))
	if monto == 0 || total == 0 {
		return partes
	}
	type residuo struct {
		i int
		r *big.Int
	}
	var residuos []residuo
	asignado := int64(0)
	bt, bm := big.NewInt(total), big.NewInt(monto)
	for i, v := range valores {
		if v == 0 {
			continue
		}
		q, r := new(big.Int).QuoRem(new(big.Int).Mul(big.NewInt(v), bm), bt, new(big.Int))
		partes[i] = q.Int64()
		asignado += partes[i]
		residuos = append(residuos, residuo{i, r})
	}
	// Los pesos que faltan, a los mayores residuos (en empate, la primera línea).
	sort.SliceStable(residuos, func(a, b int) bool { return residuos[a].r.Cmp(residuos[b].r) > 0 })
	for k := 0; asignado < monto && k < len(residuos); k++ {
		partes[residuos[k].i]++
		asignado++
	}
	return partes
}

// ivaRedondeado: base × pct / 100, al peso, con medio peso hacia arriba.
func ivaRedondeado(base int64, pct int16) int64 {
	if base <= 0 || pct <= 0 {
		return 0
	}
	n := new(big.Int).Mul(big.NewInt(base), big.NewInt(int64(pct)))
	n.Add(n, big.NewInt(50))
	return n.Quo(n, big.NewInt(100)).Int64()
}
