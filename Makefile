# Deploy de todo el proyecto. Configuración en deploy/release.env (ver release.env.example).
#   make release             API + tienda + panel (en ese orden: la API migra primero)
#   make release-api         solo la API      (igual que `make release` dentro de api/)
#   make release-shop        solo la tienda   (igual que `make release` dentro de shop/)
#   make release-dashboard   solo el panel    (igual que `make release` dentro de dashboard/)

.PHONY: release release-api release-shop release-dashboard
.NOTPARALLEL:

release: release-api release-shop release-dashboard
	@echo "✓ Deploy completo"

release-api:
	$(MAKE) -C api release

release-shop:
	$(MAKE) -C shop release

release-dashboard:
	$(MAKE) -C dashboard release
