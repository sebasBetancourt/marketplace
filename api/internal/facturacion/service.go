// Package facturacion emite facturas, notas crédito y notas débito con Factus
// (docs/plan-fase6-7-facturacion.md). Integraciones: el dueño registra las
// conexiones de Factus (credenciales cifradas, versión y ambiente) y cada
// sucursal elige la suya y sus rangos.
//
// Un documento se crea en estado "enviando", se envía a Factus y queda
// "validada" o "rechazada". Si Factus no responde, un trabajo lo reintenta con
// el mismo código de referencia (Factus devuelve el existente: no se duplica).
// Lo que el documento mueve en la cartera, el stock o el bono se aplica al
// validarse, en la misma transacción.
package facturacion

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion/factus"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/cifrado"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	maxNombre      = 60
	maxCredencial  = 200
	maxObservacion = 500
	porPagina      = 50
)

var (
	ErrSoloCuenta       = errors.New("solo un usuario de la distribuidora factura")
	ErrSinConexion      = errors.New("la sucursal no tiene conexión de Factus")
	ErrConexionInactiva = errors.New("la conexión de Factus está inactiva")
	ErrSinRango         = errors.New("la sucursal no tiene rango de numeración para este documento")
	ErrNoRechazada      = errors.New("solo se reintenta o descarta un documento rechazado")
)

type Service struct {
	pool     *pgxpool.Pool
	q        *db.Queries
	audit    *auditoria.Registrador
	cif      cifrado.Cifrador
	fac      factus.Facturador
	urls     map[string]string // ambiente → URL base de Factus
	archivos *archivos.Privado
	log      *slog.Logger
	tel      func(string) (string, error) // normaliza el teléfono de un tercero a E.164
}

// ConTelefono fija cómo se normalizan los teléfonos de los terceros.
func (s *Service) ConTelefono(normalizar func(string) (string, error)) *Service {
	s.tel = normalizar
	return s
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador, cif cifrado.Cifrador, fac factus.Facturador,
	urlSandbox, urlProduccion string, arch *archivos.Privado, log *slog.Logger) *Service {
	return &Service{
		pool: pool, q: db.New(pool), audit: audit, cif: cif, fac: fac,
		urls:     map[string]string{"sandbox": strings.TrimRight(urlSandbox, "/"), "produccion": strings.TrimRight(urlProduccion, "/")},
		archivos: arch, log: log,
	}
}

func cuentaDe(actor auth.Sesion) (int64, error) {
	if actor.ProveedorID == nil {
		return 0, ErrSoloCuenta
	}
	return *actor.ProveedorID, nil
}

func (s *Service) evento(ctx context.Context, q *db.Queries, usuario, proveedor int64, accion, entidad string, id int64, m auth.Meta, datos map[string]any) {
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &usuario, ProveedorID: &proveedor, Accion: accion,
		Entidad: entidad, EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
}

func texto(v string) pgtype.Text { return pgtype.Text{String: v, Valid: v != ""} }

func ptrTexto(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func ptrHora(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// ---------------------------------------------------------------------------
// Integraciones: conexiones de Factus
// ---------------------------------------------------------------------------

type Conexion struct {
	ID           int64      `json:"id"`
	Nombre       string     `json:"nombre"`
	Version      string     `json:"version"`
	Ambiente     string     `json:"ambiente"` // sandbox | produccion
	ClientID     string     `json:"client_id"`
	Usuario      string     `json:"usuario"`
	Activa       bool       `json:"activa"`
	VerificadaEn *time.Time `json:"verificada_en"`
	UltimoError  *string    `json:"ultimo_error"`
	Sucursales   int32      `json:"sucursales"`
	CreadoEn     time.Time  `json:"creado_en"`
}

// DatosConexion: los secretos solo llegan al crear o al cambiarlos; nunca se devuelven.
type DatosConexion struct {
	Nombre       string `json:"nombre"`
	Version      string `json:"version"`
	Ambiente     string `json:"ambiente"`
	ClientID     string `json:"client_id"`
	ClientSecret string `json:"client_secret"`
	Usuario      string `json:"usuario"`
	Password     string `json:"password"`
	Activa       *bool  `json:"activa"`
}

func (s *Service) Conexiones(ctx context.Context, actor auth.Sesion) ([]Conexion, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarConexionesFactus(ctx, prov)
	if err != nil {
		return nil, err
	}
	res := make([]Conexion, 0, len(filas))
	for _, f := range filas {
		res = append(res, Conexion{
			ID: f.ID, Nombre: f.Nombre, Version: f.Version, Ambiente: f.Ambiente, ClientID: f.ClientID, Usuario: f.Usuario,
			Activa: f.Activa, VerificadaEn: ptrHora(f.VerificadaEn), UltimoError: ptrTexto(f.UltimoError),
			Sucursales: f.Sucursales, CreadoEn: f.CreadoEn.Time,
		})
	}
	return res, nil
}

func validarConexion(in *DatosConexion, nueva bool) error {
	var err error
	if in.Nombre, err = validacion.Texto("nombre", in.Nombre, maxNombre, true); err != nil {
		return validacion.Nuevo("nombre", "Ponle un nombre a la conexión (por ejemplo, el de la empresa)")
	}
	if in.Version == "" {
		in.Version = "v2"
	}
	if in.Version != "v2" {
		return validacion.Nuevo("version", "La versión disponible es la v2")
	}
	if in.Ambiente != "sandbox" && in.Ambiente != "produccion" {
		return validacion.Nuevo("ambiente", "Elige sandbox o producción")
	}
	if in.ClientID, err = validacion.Texto("client_id", in.ClientID, maxCredencial, true); err != nil {
		return validacion.Nuevo("client_id", "Escribe el Client ID de Factus")
	}
	in.Usuario = strings.ToLower(strings.TrimSpace(in.Usuario))
	if !strings.Contains(in.Usuario, "@") || len(in.Usuario) > maxCredencial {
		return validacion.Nuevo("usuario", "Escribe el correo de la cuenta de Factus")
	}
	// Los secretos no pasan por validacion.Texto: pueden tener cualquier símbolo.
	if len(in.ClientSecret) > maxCredencial || len(in.Password) > maxCredencial {
		return validacion.Nuevo("client_secret", "La credencial es demasiado larga")
	}
	if nueva && in.ClientSecret == "" {
		return validacion.Nuevo("client_secret", "Escribe el Client Secret de Factus")
	}
	if nueva && in.Password == "" {
		return validacion.Nuevo("password", "Escribe la contraseña de la cuenta de Factus")
	}
	return nil
}

// contexto del cifrado: un secreto copiado a otra cuenta no descifra.
func contextoCifrado(prov int64, campo string) []byte {
	return []byte("factus:" + strconv.FormatInt(prov, 10) + ":" + campo)
}

func (s *Service) cifrar(prov int64, campo, valor string) ([]byte, error) {
	if valor == "" {
		return nil, nil
	}
	return s.cif.Cifrar([]byte(valor), contextoCifrado(prov, campo))
}

func (s *Service) CrearConexion(ctx context.Context, actor auth.Sesion, in DatosConexion, m auth.Meta) (Conexion, []factus.Rango, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Conexion{}, nil, err
	}
	if err := validarConexion(&in, true); err != nil {
		return Conexion{}, nil, err
	}
	secreto, err := s.cifrar(prov, "client_secret", in.ClientSecret)
	if err != nil {
		return Conexion{}, nil, err
	}
	clave, err := s.cifrar(prov, "password", in.Password)
	if err != nil {
		return Conexion{}, nil, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearConexionFactus(ctx, db.CrearConexionFactusParams{
			ProveedorID: prov, Nombre: in.Nombre, Version: in.Version, Ambiente: in.Ambiente, ClientID: in.ClientID,
			ClientSecret: secreto, Usuario: in.Usuario, Password: clave, CreadoPor: actor.UsuarioID,
		})
		if r, ok := database.ViolacionUnica(err); ok && r == "conexiones_factus_proveedor_id_nombre_key" {
			return validacion.Nuevo("nombre", "Ya tienes una conexión con ese nombre")
		}
		if err != nil {
			return err
		}
		s.evento(ctx, q, actor.UsuarioID, prov, auditoria.ConexionFactus, "conexion_factus", id, m,
			map[string]any{"accion": "creada", "ambiente": in.Ambiente, "nombre": in.Nombre})
		return nil
	})
	if err != nil {
		return Conexion{}, nil, err
	}
	return s.probarYDevolver(ctx, actor, id)
}

func (s *Service) EditarConexion(ctx context.Context, actor auth.Sesion, id int64, in DatosConexion, m auth.Meta) (Conexion, []factus.Rango, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Conexion{}, nil, err
	}
	if err := validarConexion(&in, false); err != nil {
		return Conexion{}, nil, err
	}
	antes, err := s.q.ObtenerConexionFactus(ctx, db.ObtenerConexionFactusParams{ID: id, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return Conexion{}, nil, auth.ErrNoEncontrado
	}
	if err != nil {
		return Conexion{}, nil, err
	}
	secreto, err := s.cifrar(prov, "client_secret", in.ClientSecret)
	if err != nil {
		return Conexion{}, nil, err
	}
	clave, err := s.cifrar(prov, "password", in.Password)
	if err != nil {
		return Conexion{}, nil, err
	}
	activa := antes.Activa
	if in.Activa != nil {
		activa = *in.Activa
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		_, err := q.EditarConexionFactus(ctx, db.EditarConexionFactusParams{
			Nombre: in.Nombre, Version: in.Version, Ambiente: in.Ambiente, ClientID: in.ClientID, Usuario: in.Usuario,
			ClientSecret: secreto, Password: clave, Activa: activa, ID: id, ProveedorID: prov,
		})
		if r, ok := database.ViolacionUnica(err); ok && r == "conexiones_factus_proveedor_id_nombre_key" {
			return validacion.Nuevo("nombre", "Ya tienes una conexión con ese nombre")
		}
		if err != nil {
			return err
		}
		datos := map[string]any{"accion": "editada", "ambiente": in.Ambiente, "activa": activa,
			"credenciales_cambiadas": in.ClientSecret != "" || in.Password != ""}
		if antes.Ambiente != in.Ambiente {
			datos["ambiente_antes"] = antes.Ambiente
		}
		s.evento(ctx, q, actor.UsuarioID, prov, auditoria.ConexionFactus, "conexion_factus", id, m, datos)
		return nil
	})
	if err != nil {
		return Conexion{}, nil, err
	}
	return s.probarYDevolver(ctx, actor, id)
}

// credenciales descifra las de una conexión de la cuenta.
func (s *Service) credenciales(ctx context.Context, q *db.Queries, prov, id int64) (factus.Credenciales, db.ObtenerConexionFactusRow, error) {
	c, err := q.ObtenerConexionFactus(ctx, db.ObtenerConexionFactusParams{ID: id, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return factus.Credenciales{}, c, auth.ErrNoEncontrado
	}
	if err != nil {
		return factus.Credenciales{}, c, err
	}
	secreto, err := s.cif.Descifrar(c.ClientSecret, contextoCifrado(prov, "client_secret"))
	if err != nil {
		return factus.Credenciales{}, c, fmt.Errorf("credenciales de Factus: %w", err)
	}
	clave, err := s.cif.Descifrar(c.Password, contextoCifrado(prov, "password"))
	if err != nil {
		return factus.Credenciales{}, c, fmt.Errorf("credenciales de Factus: %w", err)
	}
	return factus.Credenciales{
		Clave: strconv.FormatInt(c.ID, 10) + ":" + c.Ambiente, BaseURL: s.urls[c.Ambiente],
		ClientID: c.ClientID, ClientSecret: string(secreto), Usuario: c.Usuario, Password: string(clave),
	}, c, nil
}

// Rangos prueba la conexión trayendo sus rangos de numeración y deja anotado el resultado.
func (s *Service) Rangos(ctx context.Context, actor auth.Sesion, id int64) ([]factus.Rango, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	cr, _, err := s.credenciales(ctx, s.q, prov, id)
	if err != nil {
		return nil, err
	}
	rangos, err := s.fac.Rangos(ctx, cr)
	marca := db.MarcarConexionFactusParams{ID: id}
	if err != nil {
		marca.UltimoError = texto(mensajeFactus(err))
	} else {
		marca.VerificadaEn = pgtype.Timestamptz{Time: time.Now(), Valid: true}
	}
	if e := s.q.MarcarConexionFactus(ctx, marca); e != nil {
		return nil, e
	}
	if err != nil {
		return nil, validacion.Nuevo("conexion", mensajeFactus(err))
	}
	if rangos == nil {
		rangos = []factus.Rango{}
	}
	return rangos, nil
}

func (s *Service) probarYDevolver(ctx context.Context, actor auth.Sesion, id int64) (Conexion, []factus.Rango, error) {
	rangos, errRangos := s.Rangos(ctx, actor, id)
	todas, err := s.Conexiones(ctx, actor)
	if err != nil {
		return Conexion{}, nil, err
	}
	for _, c := range todas {
		if c.ID == id {
			if errRangos != nil {
				// Guardada, pero no se pudo probar: el panel muestra el error.
				return c, []factus.Rango{}, nil
			}
			return c, rangos, nil
		}
	}
	return Conexion{}, nil, auth.ErrNoEncontrado
}

// mensajeFactus: un texto para la persona (nunca con credenciales).
func mensajeFactus(err error) string {
	var rech *factus.ErrRechazo
	switch {
	case errors.Is(err, factus.ErrCredenciales):
		return "Factus no aceptó las credenciales. Revisa el Client ID, el Client Secret, el correo y la contraseña."
	case errors.Is(err, factus.ErrNoDisponible), errors.Is(err, context.DeadlineExceeded):
		return "Factus no respondió. Intenta de nuevo en unos minutos."
	case errors.Is(err, factus.ErrPendiente):
		return "Factus tiene un documento pendiente con esta referencia."
	case errors.As(err, &rech):
		return rech.Mensaje
	}
	return "No pudimos hablar con Factus."
}

// ---------------------------------------------------------------------------
// Configuración por sucursal
// ---------------------------------------------------------------------------

type ConfigSucursal struct {
	SucursalID       int64         `json:"sucursal_id"`
	Sucursal         string        `json:"sucursal"`
	Activa           bool          `json:"activa"`
	ConexionID       *int64        `json:"conexion_id"`
	Conexion         *string       `json:"conexion"`
	Ambiente         *string       `json:"ambiente"`
	RangoFactura     *RangoElegido `json:"rango_factura"`
	RangoNotaCredito *RangoElegido `json:"rango_nota_credito"`
	RangoNotaDebito  *RangoElegido `json:"rango_nota_debito"`
	// Compras (fase 8).
	RangoDocumentoSoporte *RangoElegido `json:"rango_documento_soporte"`
	RangoNotaAjuste       *RangoElegido `json:"rango_nota_ajuste"`
}

type RangoElegido struct {
	ID      int64  `json:"id"`
	Prefijo string `json:"prefijo"`
}

func rangoDe(id pgtype.Int4, prefijo pgtype.Text) *RangoElegido {
	if !id.Valid {
		return nil
	}
	return &RangoElegido{ID: int64(id.Int32), Prefijo: prefijo.String}
}

func (s *Service) ConfigSucursales(ctx context.Context, actor auth.Sesion) ([]ConfigSucursal, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.FacturacionDeSucursales(ctx, prov)
	if err != nil {
		return nil, err
	}
	res := make([]ConfigSucursal, 0, len(filas))
	for _, f := range filas {
		c := ConfigSucursal{
			SucursalID: f.ID, Sucursal: f.Nombre, Activa: f.Activa, Conexion: ptrTexto(f.Conexion), Ambiente: ptrTexto(f.Ambiente),
			RangoFactura:          rangoDe(f.RangoFacturaID, f.RangoFacturaPrefijo),
			RangoNotaCredito:      rangoDe(f.RangoNotaCreditoID, f.RangoNotaCreditoPrefijo),
			RangoNotaDebito:       rangoDe(f.RangoNotaDebitoID, f.RangoNotaDebitoPrefijo),
			RangoDocumentoSoporte: rangoDe(f.RangoDocumentoSoporteID, f.RangoDocumentoSoportePrefijo),
			RangoNotaAjuste:       rangoDe(f.RangoNotaAjusteID, f.RangoNotaAjustePrefijo),
		}
		if f.ConexionFactusID.Valid {
			c.ConexionID = &f.ConexionFactusID.Int64
		}
		res = append(res, c)
	}
	return res, nil
}

type DatosConfigSucursal struct {
	ConexionID            *int64        `json:"conexion_id"` // null = sin facturación
	RangoFactura          *RangoElegido `json:"rango_factura"`
	RangoNotaCredito      *RangoElegido `json:"rango_nota_credito"`
	RangoNotaDebito       *RangoElegido `json:"rango_nota_debito"`
	RangoDocumentoSoporte *RangoElegido `json:"rango_documento_soporte"`
	RangoNotaAjuste       *RangoElegido `json:"rango_nota_ajuste"`
	// Pasar a producción pide confirmarlo (D13).
	ConfirmoProduccion bool `json:"confirmo_produccion"`
}

func rangoParams(r *RangoElegido) (pgtype.Int4, pgtype.Text) {
	if r == nil || r.ID <= 0 {
		return pgtype.Int4{}, pgtype.Text{}
	}
	return pgtype.Int4{Int32: int32(r.ID), Valid: true}, texto(strings.TrimSpace(r.Prefijo))
}

func (s *Service) ConfigurarSucursal(ctx context.Context, actor auth.Sesion, sucursal int64, in DatosConfigSucursal, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	ambiente := ""
	if in.ConexionID != nil {
		c, err := s.q.ObtenerConexionFactus(ctx, db.ObtenerConexionFactusParams{ID: *in.ConexionID, ProveedorID: prov})
		if database.NoEncontrado(err) {
			return validacion.Nuevo("conexion_id", "La conexión no existe")
		}
		if err != nil {
			return err
		}
		if in.RangoFactura == nil {
			return validacion.Nuevo("rango_factura", "Elige el rango de las facturas")
		}
		ambiente = c.Ambiente
		if ambiente == "produccion" && !in.ConfirmoProduccion {
			return validacion.Nuevo("confirmo_produccion", "Confirma que esta sucursal va a emitir facturas reales ante la DIAN")
		}
	}
	params := db.ConfigurarFacturacionSucursalParams{ID: sucursal, ProveedorID: prov}
	if in.ConexionID != nil {
		params.ConexionID = pgtype.Int8{Int64: *in.ConexionID, Valid: true}
		params.RangoFacturaID, params.RangoFacturaPrefijo = rangoParams(in.RangoFactura)
		params.RangoNotaCreditoID, params.RangoNotaCreditoPrefijo = rangoParams(in.RangoNotaCredito)
		params.RangoNotaDebitoID, params.RangoNotaDebitoPrefijo = rangoParams(in.RangoNotaDebito)
		params.RangoDocumentoSoporteID, params.RangoDocumentoSoportePrefijo = rangoParams(in.RangoDocumentoSoporte)
		params.RangoNotaAjusteID, params.RangoNotaAjustePrefijo = rangoParams(in.RangoNotaAjuste)
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.ConfigurarFacturacionSucursal(ctx, params)
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor.UsuarioID, prov, auditoria.FacturacionSucursal, "sucursal", sucursal, m, map[string]any{
			"conexion_id": in.ConexionID, "ambiente": ambiente,
		})
		return nil
	})
}
