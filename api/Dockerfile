# API del marketplace: binario estático, migraciones de goose al arrancar.
# build: docker compose build   (o make up)

FROM golang:1.26-alpine AS build
WORKDIR /src
RUN apk add --no-cache ca-certificates git
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api \
	&& CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/admin ./cmd/admin \
	&& CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/goose github.com/pressly/goose/v3/cmd/goose

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata wget \
	&& adduser -D -H -u 65532 app \
	&& mkdir -p /data/archivos /data/soportes \
	&& chown app:app /data/archivos /data/soportes \
	&& chmod 700 /data/soportes
COPY --from=build /out/api /out/admin /out/goose /usr/local/bin/
COPY --from=build /src/db/migrations /migrations
COPY entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh
USER app
ENV PORT=8080 \
	MEDIA_DIR=/data/archivos \
	SOPORTES_DIR=/data/soportes \
	TZ=America/Bogota
EXPOSE 8080
VOLUME /data/archivos /data/soportes
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
	CMD wget -qO- http://127.0.0.1:8080/health || exit 1
ENTRYPOINT ["/entrypoint.sh"]
