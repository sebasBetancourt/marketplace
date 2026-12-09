// Comando admin: tareas de administración que no pasan por la API.
//
//	go run ./cmd/admin crear-superadmin -nombre "Sebastián" -email yo@ejemplo.com -telefono 3001234567
//
// La contraseña se pide por la terminal (nunca como flag, para que no quede en
// el historial del shell). Desde un pipe se lee de la primera línea de stdin.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"

	"golang.org/x/term"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/config"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/cifrado"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/telefono"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 || args[0] != "crear-superadmin" {
		return errors.New("uso: admin crear-superadmin -nombre ... [-email ...] [-telefono ...]")
	}

	fs := flag.NewFlagSet("crear-superadmin", flag.ContinueOnError)
	nombre := fs.String("nombre", "", "nombre de la persona")
	email := fs.String("email", "", "email (opcional si hay teléfono)")
	tel := fs.String("telefono", "", "celular (opcional si hay email)")
	if err := fs.Parse(args[1:]); err != nil {
		return err
	}

	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("configuración inválida:\n%w", err)
	}

	password, err := leerPassword()
	if err != nil {
		return err
	}

	ctx := context.Background()
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	cif, err := cifrado.Nuevo(cfg.AuthEncryptionKey)
	if err != nil {
		return err
	}
	norm, err := telefono.NuevoNormalizador(cfg.DefaultCountryCode)
	if err != nil {
		return err
	}

	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))
	svc := auth.NuevoService(pool, auditoria.NuevoRegistrador(db.New(pool), logger), cif, norm)

	id, err := svc.CrearUsuario(ctx, auth.NuevoUsuario{
		Nombre: *nombre, Email: *email, Telefono: *tel, Password: password, Rol: db.RolUsuarioSuperadmin,
	}, nil, auth.Meta{UserAgent: "cmd/admin"})
	if err != nil {
		return err
	}
	fmt.Printf("superadmin creado con id %d\n", id)
	return nil
}

func leerPassword() (string, error) {
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		linea, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		return strings.TrimRight(linea, "\r\n"), nil
	}

	fmt.Fprint(os.Stderr, "Contraseña: ")
	p1, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil {
		return "", err
	}
	fmt.Fprint(os.Stderr, "Repite la contraseña: ")
	p2, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil {
		return "", err
	}
	if string(p1) != string(p2) {
		return "", errors.New("las contraseñas no coinciden")
	}
	return string(p1), nil
}
