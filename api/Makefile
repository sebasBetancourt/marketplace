# Carga .env si existe, para no exportar variables a mano.
ifneq (,$(wildcard .env))
include .env
export
endif

# Destino de `make release`: deploy/release.env (compartido con la tienda y el panel).
# La línea de comandos tiene prioridad: RELEASE_SSH=otro make release
ifneq (,$(wildcard ../deploy/release.env))
include ../deploy/release.env
endif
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

# Prueba, construye la imagen en esta máquina (linux/amd64), respalda la base del
# servidor, carga la imagen y arranca Compose (las migraciones corren al arrancar).
# En el servidor se conservan `.env`, el volumen de fotos y los últimos 10 respaldos
# en $(RELEASE_PATH)/respaldos.
#   make release
release:
	@test -n "$(RELEASE_SSH)" || { echo "Define RELEASE_SSH en deploy/release.env (ver release.env.example)"; exit 1; }
	@echo "→ [api] Pruebas"
	go vet ./...
	go test ./...
	@echo "→ [api] Imagen"
	docker build --platform linux/amd64 -t marketplace-api:latest .
	ssh "$(RELEASE_SSH)" "mkdir -p '$(RELEASE_PATH)/respaldos'"
	rsync -az compose.yaml "$(RELEASE_SSH):$(RELEASE_PATH)/compose.yaml"
	@echo "→ [api] Respaldo de la base"
	ssh "$(RELEASE_SSH)" 'cd "$(RELEASE_PATH)" && if docker compose ps --status running --services | grep -qx db; then \
		f=respaldos/marketplace-$$(date +%F-%H%M%S).dump; docker compose exec -T db pg_dump -U marketplace -Fc marketplace > $$f && echo "  $$f"; \
		ls -1t respaldos/*.dump | tail -n +11 | xargs -r rm --; else echo "  (sin base corriendo, se omite)"; fi'
	@echo "→ [api] Subiendo imagen"
	docker save marketplace-api:latest | gzip | ssh "$(RELEASE_SSH)" "gunzip | docker load"
	ssh "$(RELEASE_SSH)" "cd '$(RELEASE_PATH)' && docker compose up -d --no-build --wait"
	ssh "$(RELEASE_SSH)" "curl -fsS -m 10 http://127.0.0.1:8080/health/ready >/dev/null" && echo "✓ [api] Lista"
