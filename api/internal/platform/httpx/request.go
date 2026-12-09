package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/netip"
)

const maxBody = 1 << 20 // 1 MiB

var (
	ErrNoEsJSON     = errors.New("el cuerpo debe ser application/json")
	ErrJSONInvalido = errors.New("JSON inválido")
)

// DecodeJSON lee el body como JSON. Exige Content-Type application/json: un
// formulario de otro sitio no puede enviar JSON sin pasar por CORS, lo que
// suma protección contra CSRF a la cookie SameSite=Lax.
func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if ct != "application/json" {
		return ErrNoEsJSON
	}

	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return ErrJSONInvalido
	}
	if dec.Decode(&struct{}{}) != io.EOF {
		return ErrJSONInvalido // más de un objeto JSON en el body
	}
	return nil
}

// IP devuelve la IP del cliente. Depende de que el middleware RealIP ya haya
// puesto la IP real en RemoteAddr.
func IP(r *http.Request) *netip.Addr {
	if ap, err := netip.ParseAddrPort(r.RemoteAddr); err == nil {
		a := ap.Addr().Unmap()
		return &a
	}
	if a, err := netip.ParseAddr(r.RemoteAddr); err == nil {
		a = a.Unmap()
		return &a
	}
	return nil
}
