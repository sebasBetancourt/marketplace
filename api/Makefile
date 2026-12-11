# Carga .env si existe, para no exportar variables a mano.
ifneq (,$(wildcard .env))
include .env
export
endif

# Destino de `make release`. Ej.: RELEASE_SSH=sebas@1.2.3.4
RELEASE_SSH ?=
RELEASE_PATH ?= /opt/marketplace

.PHONY: db-up db-down up down logs dev run build test vet migrate-up migrate-down migrate-status sqlc superadmin release

db-up:
	docker compose up -d --wait db

db-down:
	docker compose down

# Producción local / VPS: API + Postgres, migraciones al arrancar.
up:
	docker compose up -d --build --wait

down:
	docker compose down

logs:
	docker compose logs -f api

# Desarrollo: levanta la base, aplica migraciones pendientes y corre la API
# con recarga automática (se reinicia sola al guardar un .go).
# Si quedó el contenedor `api` de `make up`, lo para para no pelear el puerto 8080.
dev: db-up migrate-up
	-docker compose stop api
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

# Construye la imagen en esta máquina (linux/amd64), la carga en el VPS y
# arranca Compose. En el servidor se conservan `.env` y el volumen de fotos.
#   RELEASE_SSH=usuario@servidor make release
release:
	@test -n "$(RELEASE_SSH)" || { echo "Define RELEASE_SSH=usuario@servidor (en api/.env o en la línea de make)"; exit 1; }
	docker build --platform linux/amd64 -t marketplace-api:latest .
	ssh "$(RELEASE_SSH)" "mkdir -p '$(RELEASE_PATH)'"
	rsync -az compose.yaml "$(RELEASE_SSH):$(RELEASE_PATH)/compose.yaml"
	docker save marketplace-api:latest | gzip | ssh "$(RELEASE_SSH)" "gunzip | docker load"
	ssh "$(RELEASE_SSH)" "cd '$(RELEASE_PATH)' && docker compose up -d --no-build --wait"
