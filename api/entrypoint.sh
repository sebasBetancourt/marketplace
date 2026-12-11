#!/bin/sh
# Aplica las migraciones y arranca la API. Si falla goose, el contenedor no sube.
set -e

if [ -z "$DATABASE_URL" ]; then
	echo "DATABASE_URL es obligatoria" >&2
	exit 1
fi

echo "aplicando migraciones..."
/usr/local/bin/goose -dir /migrations postgres "$DATABASE_URL" up

exec /usr/local/bin/api
