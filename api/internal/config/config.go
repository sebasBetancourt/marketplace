// Package config lee y valida la configuración de la API desde variables de entorno.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"time"
)

const (
	EnvDevelopment = "development"
	EnvProduction  = "production"
)

type Config struct {
	Port               string
	Env                string
	DatabaseURL        string
	SessionTTL         time.Duration
	DefaultCountryCode string // código de país sin "+", para normalizar teléfonos
}

// Load lee la configuración y devuelve todos los errores juntos, para no
// tener que arrancar varias veces hasta encontrar cada variable mal puesta.
func Load() (Config, error) {
	cfg := Config{
		Port:               getenv("PORT", "8080"),
		Env:                getenv("ENV", EnvDevelopment),
		DatabaseURL:        os.Getenv("DATABASE_URL"),
		DefaultCountryCode: getenv("DEFAULT_COUNTRY_CODE", "57"),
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

	ttl, err := time.ParseDuration(getenv("SESSION_TTL", "720h"))
	switch {
	case err != nil:
		errs = append(errs, fmt.Errorf("SESSION_TTL inválida: %w", err))
	case ttl <= 0:
		errs = append(errs, errors.New("SESSION_TTL debe ser mayor que cero"))
	default:
		cfg.SessionTTL = ttl
	}

	if !esCodigoPais(cfg.DefaultCountryCode) {
		errs = append(errs, fmt.Errorf("DEFAULT_COUNTRY_CODE debe tener de 1 a 3 dígitos sin '+', llegó %q", cfg.DefaultCountryCode))
	}

	return cfg, errors.Join(errs...)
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
