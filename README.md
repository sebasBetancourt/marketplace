# Marketplace

Proyecto marketplace.

## Deploy

Una vez: copia `deploy/release.env.example` a `deploy/release.env` (no se sube a git) con el servidor y las URLs.

```bash
make release             # desde la raíz: API, luego tienda y panel
make release-api         # o solo una parte (también: release-shop, release-dashboard)
```

`make release` dentro de `api/`, `shop/` o `dashboard/` despliega solo esa carpeta.

- **API**: corre `go vet` y las pruebas, construye la imagen, respalda la base del servidor (quedan los últimos 10
  en `/opt/marketplace/respaldos`), sube la imagen y arranca Compose. Las migraciones se aplican al arrancar.
- **Tienda y panel**: revisan tipos, copian el código, compilan en el servidor (`deploy/release-app.sh`) y comprueban
  que la URL responda. La tienda reinicia el servicio `star-shop`; el panel se copia a `/var/www/star-panel`.

