package documento

import (
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// Ubicación del local del cliente, para el enlace de Google Maps de la guía de
// despacho. Se valida dentro de Colombia con margen (latitud −5 a 14, longitud
// −82 a −66), igual que el CHECK de la base de datos, para atrapar coordenadas
// invertidas.
type Ubicacion struct {
	Latitud, Longitud float64
}

func (u Ubicacion) Validar() error {
	if u.Latitud < -5 || u.Latitud > 14 || u.Longitud < -82 || u.Longitud > -66 {
		if u.Longitud >= -5 && u.Longitud <= 14 && u.Latitud >= -82 && u.Latitud <= -66 {
			return validacion.Nuevo("ubicacion", "Parece que la latitud y la longitud están al revés")
		}
		return validacion.Nuevo("ubicacion", "La ubicación queda fuera de Colombia")
	}
	return nil
}

// EnlaceMaps: el enlace que abre la ubicación en Google Maps (para la guía).
func (u Ubicacion) EnlaceMaps() string {
	return fmt.Sprintf("https://www.google.com/maps/search/?api=1&query=%.6f,%.6f", u.Latitud, u.Longitud)
}

var (
	// "1.2136, -77.2811" o "1.2136,-77.2811"
	patronPar = regexp.MustCompile(`^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$`)
	// ".../@1.2136,-77.2811,17z" (enlace largo de Google Maps)
	patronArroba = regexp.MustCompile(`@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)`)
	// "!3d1.2136!4d-77.2811" (enlace de un lugar)
	patronLugar = regexp.MustCompile(`!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)`)
)

// LeerUbicacion acepta coordenadas ("1.2136, -77.2811") o un enlace largo de
// Google Maps (con @lat,lng, ?q=lat,lng, query= o ll=). Los enlaces cortos
// (maps.app.goo.gl, goo.gl) no se resuelven: sería una petición a un dominio
// externo; se pide el enlace largo o las coordenadas.
func LeerUbicacion(texto string) (Ubicacion, error) {
	texto = strings.TrimSpace(texto)
	if texto == "" {
		return Ubicacion{}, validacion.Nuevo("ubicacion", "Pega el enlace de Google Maps o las coordenadas")
	}
	if len(texto) > 2000 {
		return Ubicacion{}, validacion.Nuevo("ubicacion", "El enlace es demasiado largo")
	}
	if m := patronPar.FindStringSubmatch(texto); m != nil {
		return parUbicacion(m[1], m[2])
	}
	u, err := url.Parse(texto)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return Ubicacion{}, validacion.Nuevo("ubicacion", "Pega un enlace de Google Maps o coordenadas como 1.2136, -77.2811")
	}
	host := strings.ToLower(u.Hostname())
	if host == "maps.app.goo.gl" || host == "goo.gl" {
		return Ubicacion{}, validacion.Nuevo("ubicacion",
			"Ese es un enlace corto. Ábrelo en el navegador y copia el enlace largo de la barra de direcciones, o pega las coordenadas")
	}
	if !esGoogleMaps(host, u.Path) {
		return Ubicacion{}, validacion.Nuevo("ubicacion", "El enlace no es de Google Maps")
	}
	// Prioridad: el punto marcado (!3d/!4d), luego la consulta, luego el centro del mapa (@).
	if m := patronLugar.FindStringSubmatch(texto); m != nil {
		return parUbicacion(m[1], m[2])
	}
	q := u.Query()
	for _, k := range []string{"q", "query", "ll", "destination"} {
		if m := patronPar.FindStringSubmatch(q.Get(k)); m != nil {
			return parUbicacion(m[1], m[2])
		}
	}
	if m := patronArroba.FindStringSubmatch(texto); m != nil {
		return parUbicacion(m[1], m[2])
	}
	return Ubicacion{}, validacion.Nuevo("ubicacion",
		"No encontramos las coordenadas en ese enlace. En Google Maps, mantén presionado el punto y copia las coordenadas")
}

func esGoogleMaps(host, ruta string) bool {
	if host == "maps.google.com" || strings.HasPrefix(host, "maps.google.") {
		return true
	}
	return (host == "google.com" || host == "www.google.com" || strings.HasPrefix(host, "www.google.") ||
		strings.HasPrefix(host, "google.")) && strings.HasPrefix(ruta, "/maps")
}

// NuevaUbicacion valida unas coordenadas (por ejemplo, las del GPS del celular)
// y las redondea a 6 decimales.
func NuevaUbicacion(lat, lng float64) (Ubicacion, error) {
	if math.IsNaN(lat) || math.IsNaN(lng) || math.IsInf(lat, 0) || math.IsInf(lng, 0) {
		return Ubicacion{}, validacion.Nuevo("ubicacion", "Coordenadas inválidas")
	}
	u := Ubicacion{Latitud: redondear(lat), Longitud: redondear(lng)}
	return u, u.Validar()
}

func parUbicacion(lat, lng string) (Ubicacion, error) {
	la, err1 := strconv.ParseFloat(lat, 64)
	lo, err2 := strconv.ParseFloat(lng, 64)
	if err1 != nil || err2 != nil {
		return Ubicacion{}, validacion.Nuevo("ubicacion", "Coordenadas inválidas")
	}
	u := Ubicacion{Latitud: redondear(la), Longitud: redondear(lo)}
	return u, u.Validar()
}

// redondear a 6 decimales (unos 10 cm), lo que guarda la base de datos.
func redondear(v float64) float64 {
	f, _ := strconv.ParseFloat(strconv.FormatFloat(v, 'f', 6, 64), 64)
	return f
}
