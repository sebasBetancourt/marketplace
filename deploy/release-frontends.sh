#!/usr/bin/env bash
# Sube y compila la tienda y el dashboard en el servidor, sin Docker.
#   RELEASE_SSH=usuario@servidor TIENDA_URL=https://tienda.X.sslip.io PANEL_URL=https://panel.X.sslip.io ./deploy/release-frontends.sh
# Requiere en el servidor: Node 22+, pnpm (corepack), usuario `star`, /opt/marketplace/shop.env y el servicio star-shop.
set -euo pipefail

: "${RELEASE_SSH:?Define RELEASE_SSH=usuario@servidor}"
: "${TIENDA_URL:?Define TIENDA_URL=https://tienda...}"
: "${PANEL_URL:?Define PANEL_URL=https://panel...}"
DESTINO=/opt/marketplace
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"

echo "→ Copiando código (sin node_modules ni builds)…"
for app in shop dashboard; do
  rsync -az --delete \
    --exclude node_modules --exclude .next --exclude dist --exclude '.env*' \
    "$RAIZ/$app/" "$RELEASE_SSH:$DESTINO/$app/"
done

echo "→ Compilando en el servidor…"
ssh "$RELEASE_SSH" bash -s -- "$DESTINO" "$TIENDA_URL" "$PANEL_URL" <<'REMOTO'
set -euo pipefail
DESTINO=$1; TIENDA_URL=$2; PANEL_URL=$3

cd "$DESTINO/dashboard"
pnpm install --frozen-lockfile
VITE_TIENDA_URL="$TIENDA_URL" pnpm build
sudo rsync -a --delete dist/ /var/www/star-panel/

cd "$DESTINO/shop"
pnpm install --frozen-lockfile
set -a; . "$DESTINO/shop.env"; set +a
pnpm build
# El servicio corre como `star` y Next escribe su caché en .next/cache.
sudo chown -R star:star "$DESTINO/shop"
sudo systemctl restart star-shop
systemctl --no-pager --lines=5 status star-shop
REMOTO

echo "✓ Listo: $TIENDA_URL y $PANEL_URL"
