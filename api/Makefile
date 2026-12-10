# Carga .env si existe, para no exportar variables a mano.
ifneq (,$(wildcard .env))
include .env
export
endif

.PHONY: db-up db-down dev run build test vet migrate-up migrate-down migrate-status sqlc superadmin

db-up:
	docker compose up -d --wait db

db-down:
	docker compose down

# Desarrollo: recompila y reinicia la API sola al guardar un .go.
dev:
	go tool air

run:
	go run ./cmd/api

build:
	CGO_ENABLED=0 go build -o bin/api ./cmd/api

test:
	go test ./...

vet:
	go vet ./...

migrate-up:
	goose -dir db/migrations postgres "$(DATABASE_URL)" up

migrate-down:
	goose -dir db/migrations postgres "$(DATABASE_URL)" down

migrate-status:
	goose -dir db/migrations postgres "$(DATABASE_URL)" status

sqlc:
	sqlc generate

# Crea un superadmin. La contraseña se pide por la terminal (no queda en el historial).
#   make superadmin NOMBRE="Tu nombre" EMAIL=tu@email.com TELEFONO=3001234567
superadmin:
	go run ./cmd/admin crear-superadmin -nombre "$(NOMBRE)" -email "$(EMAIL)" -telefono "$(TELEFONO)"
