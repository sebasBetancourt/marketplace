// Package config lee y valida la configuración de la API desde variables de entorno.
package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	EnvDevelopment = "development"
	EnvProduction  = "production"
)

type Config struct {
	Port               string
	Env                string
	DatabaseURL        string
	DefaultCountryCode string // código de país sin "+", para normalizar teléfonos
	// Llave de 32 bytes para cifrar secretos guardados en la base de datos
	// (secretos TOTP). Si se pierde, los usuarios con 2FA deben reconfigurarlo.
	AuthEncryptionKey []byte
	// Proxies propios delante de la API que agregan X-Forwarded-For. 0 ignora
	// la cabecera; en Railway o Render es 1. Si se pone un número mayor que el
	// real, cualquiera puede falsear su IP y saltarse los límites.
	TrustedProxies int
	// Carpeta en disco para las fotos de producto. Las URLs públicas son
	// /archivos/<nombre>; el nombre lo elige la API (no el cliente).
	MediaDir string
	// Carpeta en disco para los soportes de egresos (fotos o PDF). Es privada:
	// nunca se sirve como estática, solo a través de la API con sesión y permiso.
	SoportesDir string
	// URLs de Factus por ambiente. Solo se cambian para las pruebas (un Factus simulado).
	FactusURLSandbox    string
	FactusURLProduccion string
}

// Load lee la configuración y devuelve todos los errores juntos, para no
// tener que arrancar varias veces hasta encontrar cada variable mal puesta.
func Load() (Config, error) {
	cfg := Config{
		Port:                getenv("PORT", "8080"),
		Env:                 getenv("ENV", EnvDevelopment),
		DatabaseURL:         os.Getenv("DATABASE_URL"),
		DefaultCountryCode:  getenv("DEFAULT_COUNTRY_CODE", "57"),
		MediaDir:            getenv("MEDIA_DIR", "data/archivos"),
		SoportesDir:         getenv("SOPORTES_DIR", "data/soportes"),
		FactusURLSandbox:    getenv("FACTUS_URL_SANDBOX", "https://api-sandbox.factus.com.co"),
		FactusURLProduccion: getenv("FACTUS_URL_PRODUCCION", "https://api.factus.com.co"),
	}

	var errs []error

	if _, err := strconv.ParseUint(cfg.Port, 10, 16); err != nil {
		errs = append(errs, fmt.Errorf("PORT inválido: %q", cfg.Port))
	}

	if cfg.Env != EnvDevelopment && cfg.Env != EnvProduction {
		errs = append(errs, fmt.Errorf("ENV debe ser %q o %q, llegó %q", EnvDevelopment, EnvProduction, cfg.Env))
	}

	if cfg.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL es obligatoria"))
	}

	if llave, err := base64.StdEncoding.DecodeString(os.Getenv("AUTH_ENCRYPTION_KEY")); err != nil || len(llave) != 32 {
		errs = append(errs, errors.New("AUTH_ENCRYPTION_KEY debe ser 32 bytes en base64 (generar con: openssl rand -base64 32)"))
	} else {
		cfg.AuthEncryptionKey = llave
	}

	if n, err := strconv.Atoi(getenv("TRUSTED_PROXIES", "0")); err != nil || n < 0 || n > 5 {
		errs = append(errs, errors.New("TRUSTED_PROXIES debe ser un número entre 0 y 5"))
	} else {
		cfg.TrustedProxies = n
	}

	if !esCodigoPais(cfg.DefaultCountryCode) {
		errs = append(errs, fmt.Errorf("DEFAULT_COUNTRY_CODE debe tener de 1 a 3 dígitos sin '+', llegó %q", cfg.DefaultCountryCode))
	}

	// Los soportes son privados: si quedaran dentro de la carpeta de fotos, una
	// configuración de estáticos los podría servir sin sesión.
	if dentroDe(cfg.SoportesDir, cfg.MediaDir) {
		errs = append(errs, errors.New("SOPORTES_DIR no puede ser MEDIA_DIR ni estar dentro de ella"))
	}

	return cfg, errors.Join(errs...)
}

// dentroDe: la carpeta a es b o está dentro de b.
func dentroDe(a, b string) bool {
	absA, errA := filepath.Abs(a)
	absB, errB := filepath.Abs(b)
	if errA != nil || errB != nil {
		return false
	}
	rel, err := filepath.Rel(absB, absA)
	return err == nil && (rel == "." || !strings.HasPrefix(rel, ".."))
}

func (c Config) IsProduction() bool {
	return c.Env == EnvProduction
}

func getenv(key, def string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return def
}

func esCodigoPais(s string) bool {
	if len(s) < 1 || len(s) > 3 || s[0] == '0' {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}
