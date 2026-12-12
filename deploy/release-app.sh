#!/usr/bin/env bash
# Sube y compila una app de frontend en el servidor, sin Docker.
#   ./deploy/release-app.sh shop        (o dashboard)
# Lo llaman `make release` (raíz) y `make release` dentro de shop/ o dashboard/.
# Configuración en deploy/release.env (ver release.env.example); las variables
# de entorno tienen prioridad.
# Requiere en el servidor: Node 22+, pnpm, el usuario `star`, $RELEASE_PATH/shop.env,
# el servicio star-shop y /var/www/star-panel (ver deploy/).
set -euo pipefail

APP=${1:?Uso: release-app.sh shop|dashboard}
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"

# Carga release.env sin pisar lo que ya venga en el entorno.
if [[ -f "$RAIZ/deploy/release.env" ]]; then
  while IFS='=' read -r k v; do
    [[ -z "$k" || "$k" == \#* ]] && continue
    [[ -z "${!k:-}" ]] && export "$k=$v"
  done < "$RAIZ/deploy/release.env"
fi
: "${RELEASE_SSH:?Define RELEASE_SSH en deploy/release.env}"
RELEASE_PATH=${RELEASE_PATH:-/opt/marketplace}

case "$APP" in
  shop) URL=${TIENDA_URL:?Define TIENDA_URL en deploy/release.env} ;;
  dashboard) URL=${PANEL_URL:?Define PANEL_URL en deploy/release.env}; : "${TIENDA_URL:?Define TIENDA_URL}" ;;
  *) echo "App desconocida: $APP (usa shop o dashboard)"; exit 1 ;;
esac

echo "→ [$APP] Revisando tipos antes de subir…"
if [[ "$APP" == dashboard ]]; then
  (cd "$RAIZ/$APP" && pnpm exec tsc -b --noEmit)
else
  (cd "$RAIZ/$APP" && pnpm exec tsc --noEmit)
fi

echo "→ [$APP] Copiando código a $RELEASE_SSH:$RELEASE_PATH/$APP…"
rsync -az --delete \
  --exclude node_modules --exclude .next --exclude dist --exclude '.env*' --exclude tsconfig.tsbuildinfo \
  "$RAIZ/$APP/" "$RELEASE_SSH:$RELEASE_PATH/$APP/"

echo "→ [$APP] Compilando en el servidor…"
ssh "$RELEASE_SSH" bash -s -- "$APP" "$RELEASE_PATH" "${TIENDA_URL:-}" <<'REMOTO'
set -euo pipefail
APP=$1; DESTINO=$2; TIENDA_URL=$3
cd "$DESTINO/$APP"
pnpm install --frozen-lockfile

if [[ "$APP" == dashboard ]]; then
  VITE_TIENDA_URL="$TIENDA_URL" pnpm build
  rsync -a --delete dist/ /var/www/star-panel/
else
  set -a; . "$DESTINO/shop.env"; set +a
  pnpm build
  # El servicio corre como `star` y Next escribe su caché en .next/cache.
  chown -R star:star "$DESTINO/shop"
  systemctl restart star-shop
  sleep 2
  systemctl is-active --quiet star-shop || { journalctl -u star-shop -n 30 --no-pager; exit 1; }
fi
REMOTO

echo "→ [$APP] Comprobando $URL…"
for i in 1 2 3 4 5; do
  if curl -fsS -o /dev/null -m 15 "$URL"; then echo "✓ [$APP] Listo: $URL"; exit 0; fi
  sleep 3
done
echo "✗ [$APP] $URL no responde. Revisa en el servidor: journalctl -u star-shop -n 50"
exit 1
