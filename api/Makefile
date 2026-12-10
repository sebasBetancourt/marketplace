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

# Desarrollo: levanta la base, aplica migraciones pendientes y corre la API
# con recarga automática (se reinicia sola al guardar un .go).
dev: db-up migrate-up
	go tool air

run: db-up migrate-up
	go run ./cmd/api

build:
	CGO_ENABLED=0 go build -o bin/api ./cmd/api

test:
	go test ./...

vet:
	go vet ./...

migrate-up:
	go tool goose -dir db/migrations postgres "$(DATABASE_URL)" up

migrate-down:
	go tool goose -dir db/migrations postgres "$(DATABASE_URL)" down

migrate-status:
	go tool goose -dir db/migrations postgres "$(DATABASE_URL)" status

sqlc:
	go tool sqlc generate

# Crea un superadmin. La contraseña se pide por la terminal (no queda en el historial).
#   make superadmin NOMBRE="Tu nombre" EMAIL=tu@email.com TELEFONO=3001234567
superadmin: db-up migrate-up
	go run ./cmd/admin crear-superadmin -nombre "$(NOMBRE)" -email "$(EMAIL)" -telefono "$(TELEFONO)"
