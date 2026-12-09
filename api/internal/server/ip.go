package server

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
)

// ipReal pone en RemoteAddr la IP real del cliente, de la que dependen el
// rate limiting, el bloqueo de login y la auditoría.
//
// X-Forwarded-For lo puede escribir cualquiera: un atacante manda
// "X-Forwarded-For: 1.2.3.4" y el proxy de la plataforma AGREGA la IP real al
// final ("1.2.3.4, <ip real>"). Por eso la lista se lee desde la derecha y solo
// se confía en tantos saltos como proxies propios haya delante de la API:
//
//	proxies = 0  → se ignora la cabecera (desarrollo, o API expuesta directo)
//	proxies = 1  → Railway, Render o un Nginx propio
//	proxies = 2  → por ejemplo, Cloudflare delante de Railway
//
// Si la cabecera trae menos entradas de las esperadas, se usa la conexión.
func ipReal(proxies int) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if proxies <= 0 {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if ip, ok := ipDeCabecera(r.Header.Values("X-Forwarded-For"), proxies); ok {
				r.RemoteAddr = ip
			}
			next.ServeHTTP(w, r)
		})
	}
}

func ipDeCabecera(valores []string, proxies int) (string, bool) {
	var ips []string
	for _, v := range valores {
		for _, p := range strings.Split(v, ",") {
			ips = append(ips, strings.TrimSpace(p))
		}
	}
	i := len(ips) - proxies
	if i < 0 {
		return "", false
	}
	a, err := netip.ParseAddr(ips[i])
	if err != nil {
		return "", false
	}
	return net.JoinHostPort(a.Unmap().String(), "0"), true
}
