package clientes

// Datos fiscales del cliente y condiciones comerciales por sucursal
// (docs/plan-fase2-clientes.md).
//
// Los datos fiscales son de la ferretería y se comparten entre cuentas (D1): los
// edita cualquier cuenta que la tenga como cliente, la propia ferretería y el
// superadmin (D2), y cada cambio queda en la auditoría con el antes y el
// después. Las condiciones (contado o crédito, plazo, cupo y bloqueo) son de la
// relación sucursal–cliente (D3) y las define la cuenta (D4).

import (
	"context"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxNombreComercial = 200
	maxMotivoBloqueo   = 300
	maxBusquedaMpio    = 60
)

// ---------------------------------------------------------------------------
// Municipios
// ---------------------------------------------------------------------------

type Municipio struct {
	Codigo       string `json:"codigo"`
	Nombre       string `json:"nombre"`
	Departamento string `json:"departamento"`
}

// sinTildes: minúsculas y sin tildes, como compara BuscarMunicipios.
func sinTildes(s string) string {
	t := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ = transform.String(t, strings.ToLower(s))
	return s
}

// BuscarMunicipios: hasta 20 por nombre (sin importar tildes) o por código. Con
// menos de 2 letras no busca.
func (s *Service) BuscarMunicipios(ctx context.Context, texto string) ([]Municipio, error) {
	texto, err := validacion.Texto("q", texto, maxBusquedaMpio, false)
	if err != nil {
		return nil, err
	}
	res := []Municipio{}
	if len([]rune(texto)) < 2 {
		return res, nil
	}
	filas, err := s.q.BuscarMunicipios(ctx, validacion.EscaparLike(sinTildes(texto)))
	if err != nil {
		return nil, err
	}
	for _, m := range filas {
		res = append(res, Municipio{Codigo: m.Codigo, Nombre: m.Nombre, Departamento: m.Departamento})
	}
	return res, nil
}

// ---------------------------------------------------------------------------
// Datos fiscales
// ---------------------------------------------------------------------------

type Ubicacion struct {
	Latitud    float64 `json:"latitud"`
	Longitud   float64 `json:"longitud"`
	EnlaceMaps string  `json:"enlace_maps"`
}

type Fiscal struct {
	TipoPersona     *string `json:"tipo_persona"`     // juridica | natural
	TipoDocumento   *string `json:"tipo_documento"`   // código de Factus (13, 31…)
	NumeroDocumento *string `json:"numero_documento"` // sin DV
	DV              *int    `json:"dv"`               // solo NIT
	// Documento para mostrar: "900123456-8" o "1085123456".
	Documento         *string    `json:"documento"`
	RazonSocial       string     `json:"razon_social"`
	NombreComercial   *string    `json:"nombre_comercial"`
	Responsabilidades []string   `json:"responsabilidades"`
	Tributo           string     `json:"tributo"`
	Municipio         *Municipio `json:"municipio"`
	Direccion         string     `json:"direccion"`
	Telefono          string     `json:"telefono"`
	Email             *string    `json:"email"`
	EmailFacturacion  *string    `json:"email_facturacion"`
	Ubicacion         *Ubicacion `json:"ubicacion"`
	// Lo que falta para facturar con Factus (D9). No bloquea pedidos.
	Faltantes []string `json:"faltantes"`
	Completo  bool     `json:"completo"`
	// Última edición: la cuenta, "La ferretería" o la administración de la plataforma.
	ActualizadoEn  *time.Time `json:"actualizado_en"`
	ActualizadoPor *string    `json:"actualizado_por"`
}

// faltantesFiscales: lo que pide Factus y todavía no hay. Razón social,
// dirección, teléfono, responsabilidades y tributo siempre tienen valor. Si falta
// el correo de facturación se usa el email del negocio.
//
// Mismo criterio que el filtro fiscal_incompleto de ListarClientes (SQL): si
// cambia uno, cambia el otro.
func faltantesFiscales(tipoPersona, tipoDocumento, numero, municipio, emailFacturacion, email pgtype.Text) []string {
	f := []string{}
	if !tipoPersona.Valid {
		f = append(f, "tipo_persona")
	}
	if !tipoDocumento.Valid || !numero.Valid {
		f = append(f, "documento")
	}
	if !municipio.Valid {
		f = append(f, "municipio")
	}
	if !emailFacturacion.Valid && !email.Valid {
		f = append(f, "email_facturacion")
	}
	return f
}

func (s *Service) fiscal(ctx context.Context, q *db.Queries, id int64) (Fiscal, error) {
	c, err := q.FiscalDeCliente(ctx, id)
	if database.NoEncontrado(err) {
		return Fiscal{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Fiscal{}, err
	}
	f := Fiscal{
		TipoPersona: ptrTexto(c.TipoPersona), TipoDocumento: ptrTexto(c.TipoDocumento), NumeroDocumento: ptrTexto(c.Nit),
		RazonSocial: c.RazonSocial, NombreComercial: ptrTexto(c.NombreComercial), Responsabilidades: c.Responsabilidades,
		Tributo: c.Tributo, Direccion: c.Direccion, Telefono: c.Telefono, Email: ptrTexto(c.Email),
		EmailFacturacion: ptrTexto(c.EmailFacturacion), ActualizadoEn: ptrFecha(c.FiscalActualizadoEn),
		Faltantes: faltantesFiscales(c.TipoPersona, c.TipoDocumento, c.Nit, c.MunicipioCodigo, c.EmailFacturacion, c.Email),
	}
	f.Completo = len(f.Faltantes) == 0
	if c.Nit.Valid {
		d := documento.Documento{Tipo: documento.Tipo(c.TipoDocumento.String), Numero: c.Nit.String}
		if c.Dv.Valid {
			dv := int(c.Dv.Int16)
			d.DV, f.DV = &dv, &dv
		}
		texto := d.Texto()
		f.Documento = &texto
	}
	if c.MunicipioCodigo.Valid {
		f.Municipio = &Municipio{Codigo: c.MunicipioCodigo.String, Nombre: c.MunicipioNombre.String, Departamento: c.MunicipioDepartamento.String}
	}
	if lat, err := c.Latitud.Float64Value(); err == nil && lat.Valid {
		if lng, err := c.Longitud.Float64Value(); err == nil && lng.Valid {
			u := documento.Ubicacion{Latitud: lat.Float64, Longitud: lng.Float64}
			f.Ubicacion = &Ubicacion{Latitud: u.Latitud, Longitud: u.Longitud, EnlaceMaps: u.EnlaceMaps()}
		}
	}
	if c.FiscalActualizadoEn.Valid {
		// Solo la cuenta, no la persona: los datos se comparten entre cuentas.
		quien := "Administración de S.T.A.R"
		switch {
		case c.ActualizadoPorCuenta.Valid:
			quien = c.ActualizadoPorCuenta.String
		case c.ActualizadoPorFerreteria:
			quien = "La ferretería"
		}
		f.ActualizadoPor = &quien
	}
	return f, nil
}

// DatosFiscales: lo que envía el formulario. Todo lo fiscal es opcional (se
// puede completar por partes); razón social, dirección y teléfono no.
type DatosFiscales struct {
	TipoPersona       string   `json:"tipo_persona"`
	TipoDocumento     string   `json:"tipo_documento"`
	NumeroDocumento   string   `json:"numero_documento"`
	DV                *int     `json:"dv"`
	RazonSocial       string   `json:"razon_social"`
	NombreComercial   string   `json:"nombre_comercial"`
	Responsabilidades []string `json:"responsabilidades"`
	Tributo           string   `json:"tributo"`
	MunicipioCodigo   string   `json:"municipio_codigo"`
	Direccion         string   `json:"direccion"`
	Telefono          string   `json:"telefono"`
	Email             string   `json:"email"`
	EmailFacturacion  string   `json:"email_facturacion"`
	// Enlace de Google Maps o "lat, lng". Vacío = sin ubicación; sin el campo
	// (null), se deja la que tenía: la tienda la cambia aparte, con el GPS.
	Ubicacion *string `json:"ubicacion"`
}

// fiscalLimpio: los datos validados, listos para guardar.
type fiscalLimpio struct {
	params    db.ActualizarFiscalClienteParams
	documento *documento.Documento
}

func (s *Service) limpiarFiscal(ctx context.Context, q *db.Queries, in DatosFiscales, ciudadActual string) (fiscalLimpio, error) {
	var err error
	campos := []struct {
		nombre      string
		valor       *string
		maximo      int
		obligatorio bool
	}{
		{"razon_social", &in.RazonSocial, maxRazonSocial, true},
		{"nombre_comercial", &in.NombreComercial, maxNombreComercial, false},
		{"numero_documento", &in.NumeroDocumento, maxNIT, false},
		{"direccion", &in.Direccion, maxDireccion, true},
		{"telefono", &in.Telefono, 30, true},
		{"email", &in.Email, maxEmail, false},
		{"email_facturacion", &in.EmailFacturacion, maxEmail, false},
	}
	for _, c := range campos {
		if *c.valor, err = validacion.Texto(c.nombre, *c.valor, c.maximo, c.obligatorio); err != nil {
			return fiscalLimpio{}, err
		}
	}
	if in.Telefono, err = s.auth.NormalizarTelefono(in.Telefono); err != nil {
		return fiscalLimpio{}, validacion.Nuevo("telefono", "Número de teléfono inválido")
	}
	for _, e := range []struct{ campo, valor string }{{"email", in.Email}, {"email_facturacion", in.EmailFacturacion}} {
		if e.valor != "" && !strings.Contains(e.valor, "@") {
			return fiscalLimpio{}, validacion.Nuevo(e.campo, "Email inválido")
		}
	}

	p := db.ActualizarFiscalClienteParams{
		RazonSocial: in.RazonSocial, NombreComercial: texto(in.NombreComercial), Ciudad: ciudadActual,
		Direccion: in.Direccion, Telefono: in.Telefono, Email: texto(strings.ToLower(in.Email)),
		EmailFacturacion: texto(strings.ToLower(in.EmailFacturacion)),
	}

	if in.TipoPersona != "" && !documento.TipoPersonaValido(in.TipoPersona) {
		return fiscalLimpio{}, validacion.Nuevo("tipo_persona", "Elige persona jurídica o natural")
	}
	p.TipoPersona = texto(in.TipoPersona)

	res := fiscalLimpio{}
	switch {
	case in.TipoDocumento == "" && in.NumeroDocumento == "":
		if in.DV != nil {
			return fiscalLimpio{}, validacion.Nuevo("dv", "El dígito de verificación solo aplica al NIT")
		}
	case in.TipoDocumento == "":
		return fiscalLimpio{}, validacion.Nuevo("tipo_documento", "Elige el tipo de documento")
	case in.NumeroDocumento == "":
		return fiscalLimpio{}, validacion.Nuevo("numero_documento", "Escribe el número de documento")
	default:
		d, err := documento.Normalizar(documento.Tipo(in.TipoDocumento), in.NumeroDocumento, in.DV, "numero_documento")
		if err != nil {
			return fiscalLimpio{}, err
		}
		res.documento = &d
		p.TipoDocumento = texto(string(d.Tipo))
		p.Nit = texto(d.Numero)
		if d.DV != nil {
			p.Dv = pgtype.Int2{Int16: int16(*d.DV), Valid: true}
		}
	}
	if in.TipoPersona == "juridica" && in.TipoDocumento != "" && in.TipoDocumento != string(documento.NIT) {
		return fiscalLimpio{}, validacion.Nuevo("tipo_documento", "Una persona jurídica se identifica con NIT")
	}

	if p.Responsabilidades, err = documento.NormalizarResponsabilidades(in.Responsabilidades); err != nil {
		return fiscalLimpio{}, err
	}
	if in.Tributo == "" {
		in.Tributo = "ZZ"
	}
	if !documento.TributoValido(in.Tributo) {
		return fiscalLimpio{}, validacion.Nuevo("tributo", "Elige si es responsable de IVA o no aplica")
	}
	p.Tributo = in.Tributo

	if in.MunicipioCodigo != "" {
		m, err := q.ObtenerMunicipio(ctx, in.MunicipioCodigo)
		if database.NoEncontrado(err) {
			return fiscalLimpio{}, validacion.Nuevo("municipio_codigo", "Elige el municipio de la lista")
		}
		if err != nil {
			return fiscalLimpio{}, err
		}
		// La ciudad que se muestra en listas y pedidos sale del municipio.
		p.MunicipioCodigo, p.Ciudad = texto(m.Codigo), m.Nombre
	}

	if in.Ubicacion != nil && strings.TrimSpace(*in.Ubicacion) != "" {
		texto, err := validacion.Texto("ubicacion", *in.Ubicacion, 2000, false)
		if err != nil {
			return fiscalLimpio{}, err
		}
		u, err := documento.LeerUbicacion(texto)
		if err != nil {
			return fiscalLimpio{}, err
		}
		p.Latitud = pgtype.Float8{Float64: u.Latitud, Valid: true}
		p.Longitud = pgtype.Float8{Float64: u.Longitud, Valid: true}
	}
	res.params = p
	return res, nil
}

// paraAuditoria: los datos fiscales como quedan guardados, para comparar el antes y el después.
func (f Fiscal) paraAuditoria() map[string]any {
	m := map[string]any{
		"tipo_persona": f.TipoPersona, "documento": f.Documento, "tipo_documento": f.TipoDocumento,
		"razon_social": f.RazonSocial, "nombre_comercial": f.NombreComercial,
		"responsabilidades": strings.Join(f.Responsabilidades, ","), "tributo": f.Tributo,
		"direccion": f.Direccion, "telefono": f.Telefono, "email": f.Email, "email_facturacion": f.EmailFacturacion,
		"municipio": nil, "ubicacion": nil,
	}
	if f.Municipio != nil {
		m["municipio"] = f.Municipio.Codigo
	}
	if f.Ubicacion != nil {
		m["ubicacion"] = []float64{f.Ubicacion.Latitud, f.Ubicacion.Longitud}
	}
	return m
}

// diferencias: {"campo": {"antes": …, "ahora": …}} solo con lo que cambió.
func diferencias(antes, ahora map[string]any) map[string]any {
	res := map[string]any{}
	for k, a := range antes {
		b := ahora[k]
		if !igual(a, b) {
			res[k] = map[string]any{"antes": a, "ahora": b}
		}
	}
	return res
}

func igual(a, b any) bool {
	valor := func(v any) any {
		switch x := v.(type) {
		case *string:
			if x == nil {
				return nil
			}
			return *x
		case []float64:
			if x == nil {
				return nil
			}
			return [2]float64{x[0], x[1]}
		}
		return v
	}
	return valor(a) == valor(b)
}

// guardarFiscal valida y guarda los datos fiscales de un cliente, con auditoría.
// Quien llama ya comprobó que el actor puede editarlos (panel o tienda).
func (s *Service) guardarFiscal(ctx context.Context, actor auth.Sesion, id int64, in DatosFiscales, m auth.Meta) error {
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		antes, err := s.fiscal(ctx, q, id)
		if err != nil {
			return err
		}
		actual, err := q.FiscalDeCliente(ctx, id)
		if err != nil {
			return err
		}
		limpio, err := s.limpiarFiscal(ctx, q, in, actual.Ciudad)
		if err != nil {
			return err
		}
		if in.Ubicacion == nil && antes.Ubicacion != nil {
			limpio.params.Latitud = pgtype.Float8{Float64: antes.Ubicacion.Latitud, Valid: true}
			limpio.params.Longitud = pgtype.Float8{Float64: antes.Ubicacion.Longitud, Valid: true}
		}
		limpio.params.ID = id
		limpio.params.UsuarioID = pgtype.Int8{Int64: actor.UsuarioID, Valid: true}
		if err := q.ActualizarFiscalCliente(ctx, limpio.params); err != nil {
			if r, ok := database.ViolacionUnica(err); ok && r == "clientes_documento_key" {
				return validacion.Nuevo("numero_documento", "Ya hay otra ferretería registrada con ese documento")
			}
			return err
		}
		ahora, err := s.fiscal(ctx, q, id)
		if err != nil {
			return err
		}
		cambios := diferencias(antes.paraAuditoria(), ahora.paraAuditoria())
		if len(cambios) == 0 {
			return nil
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: auditoria.ClienteFiscal,
			Entidad: "cliente", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: cambios,
		})
		return nil
	})
}

// EditarFiscal (panel): cualquier cuenta que tenga a la ferretería como cliente
// en una sucursal visible para el usuario, o el superadmin (D2).
func (s *Service) EditarFiscal(ctx context.Context, actor auth.Sesion, id int64, in DatosFiscales, m auth.Meta) (Detalle, error) {
	if _, err := s.Obtener(ctx, actor, id); err != nil {
		return Detalle{}, err
	}
	if err := s.guardarFiscal(ctx, actor, id, in, m); err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// ---------------------------------------------------------------------------
// Condiciones comerciales y bloqueo
// ---------------------------------------------------------------------------

type Condicion struct {
	SucursalID int64  `json:"sucursal_id"`
	Sucursal   string `json:"sucursal"`
	Proveedor  string `json:"proveedor"`
	FormaPago  string `json:"forma_pago"` // contado | credito
	PlazoDias  *int32 `json:"plazo_dias"`
	Cupo       *int64 `json:"cupo"` // null = sin cupo
	// El plazo que se propone al pasar a crédito.
	PlazoCreditoDefecto int32      `json:"plazo_credito_defecto"`
	Bloqueado           bool       `json:"bloqueado"`
	BloqueadoEn         *time.Time `json:"bloqueado_en"`
	MotivoBloqueo       *string    `json:"motivo_bloqueo"`
	BloqueadoPor        *string    `json:"bloqueado_por"`
	// El vendedor asignado en esta sucursal (informe de ventas por vendedor).
	VendedorID *int64  `json:"vendedor_id"`
	Vendedor   *string `json:"vendedor"`
}

func (s *Service) condiciones(ctx context.Context, prov pgtype.Int8, sucursalIDs []int64, id int64) ([]Condicion, error) {
	filas, err := s.q.CondicionesDeCliente(ctx, db.CondicionesDeClienteParams{ClienteID: id, ProveedorID: prov, SucursalIds: sucursalIDs})
	if err != nil {
		return nil, err
	}
	res := make([]Condicion, len(filas))
	for i, f := range filas {
		res[i] = Condicion{
			SucursalID: f.SucursalID, Sucursal: f.SucursalNombre, Proveedor: f.ProveedorNombre, FormaPago: f.FormaPago,
			PlazoCreditoDefecto: f.PlazoCreditoDefecto, Bloqueado: f.BloqueadoEn.Valid, BloqueadoEn: ptrFecha(f.BloqueadoEn),
			MotivoBloqueo: ptrTexto(f.MotivoBloqueo), BloqueadoPor: ptrTexto(f.BloqueadoPorNombre),
			Vendedor: ptrTexto(f.Vendedor),
		}
		if f.VendedorID.Valid {
			res[i].VendedorID = &f.VendedorID.Int64
		}
		if f.PlazoDias.Valid {
			res[i].PlazoDias = &f.PlazoDias.Int32
		}
		if f.Cupo.Valid {
			res[i].Cupo = &f.Cupo.Int64
		}
	}
	return res, nil
}

type DatosCondiciones struct {
	SucursalID *int64 `json:"sucursal_id"` // sin ella, la principal
	FormaPago  string `json:"forma_pago"`
	PlazoDias  *int32 `json:"plazo_dias"` // a crédito sin plazo: el de la sucursal
	Cupo       *int64 `json:"cupo"`       // null = sin cupo
}

// vinculo resuelve la sucursal (visible para el usuario) de una cuenta. Las
// condiciones las define la distribuidora, no el superadmin.
func (s *Service) vinculo(ctx context.Context, actor auth.Sesion, pedida *int64) (proveedorID, sucursalID int64, err error) {
	if actor.ProveedorID == nil {
		return 0, 0, validacion.Nuevo("sucursal_id", "Las condiciones las define cada distribuidora")
	}
	sucursalID, err = sucursales.Resolver(ctx, s.q, actor, pedida)
	return *actor.ProveedorID, sucursalID, err
}

func (s *Service) EditarCondiciones(ctx context.Context, actor auth.Sesion, id int64, in DatosCondiciones, m auth.Meta) (Detalle, error) {
	prov, suc, err := s.vinculo(ctx, actor, in.SucursalID)
	if err != nil {
		return Detalle{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		antes, err := q.CondicionParaCambio(ctx, db.CondicionParaCambioParams{ClienteID: id, SucursalID: suc, ProveedorID: prov})
		if database.NoEncontrado(err) {
			// No es cliente de esa sucursal.
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		p, err := armarCondiciones(in.FormaPago, in.PlazoDias, in.Cupo, antes.PlazoCreditoDefecto)
		if err != nil {
			return err
		}
		p.ClienteID, p.SucursalID, p.ProveedorID = id, suc, prov
		if err := q.ActualizarCondiciones(ctx, p); err != nil {
			return err
		}
		cambios := diferencias(
			map[string]any{"forma_pago": antes.FormaPago, "plazo_dias": entero32(antes.PlazoDias), "cupo": entero64(antes.Cupo)},
			map[string]any{"forma_pago": p.FormaPago, "plazo_dias": entero32(p.PlazoDias), "cupo": entero64(p.Cupo)},
		)
		if len(cambios) > 0 {
			cambios["sucursal_id"] = suc
			s.audit.RegistrarCon(ctx, q, auditoria.Evento{
				UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: auditoria.ClienteCondiciones,
				Entidad: "cliente", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: cambios,
			})
		}
		return nil
	})
	if err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// armarCondiciones valida contado o crédito (el panel y la importación usan la
// misma regla). A contado no hay plazo ni cupo; a crédito sin plazo, el de la
// sucursal; cupo vacío = sin límite.
func armarCondiciones(forma string, plazoDias *int32, cupo *int64, plazoDefecto int32) (db.ActualizarCondicionesParams, error) {
	p := db.ActualizarCondicionesParams{FormaPago: forma}
	switch forma {
	case "contado":
	case "credito":
		plazo := plazoDefecto
		if plazoDias != nil {
			plazo = *plazoDias
		}
		if plazo < 1 || plazo > 365 {
			return p, validacion.Nuevo("plazo_dias", "El plazo debe estar entre 1 y 365 días")
		}
		p.PlazoDias = pgtype.Int4{Int32: plazo, Valid: true}
		if cupo != nil {
			if *cupo <= 0 {
				return p, validacion.Nuevo("cupo", "Escribe un cupo mayor a cero, o déjalo vacío para no tener límite")
			}
			p.Cupo = pgtype.Int8{Int64: *cupo, Valid: true}
		}
	default:
		return p, validacion.Nuevo("forma_pago", "Elige contado o crédito")
	}
	return p, nil
}

type DatosBloqueo struct {
	SucursalID *int64 `json:"sucursal_id"`
	Bloqueado  bool   `json:"bloqueado"`
	Motivo     string `json:"motivo"` // obligatorio al bloquear
}

// CambiarBloqueo bloquea o desbloquea los pedidos nuevos de la ferretería a una
// sucursal (D5). Es siempre manual.
func (s *Service) CambiarBloqueo(ctx context.Context, actor auth.Sesion, id int64, in DatosBloqueo, m auth.Meta) (Detalle, error) {
	prov, suc, err := s.vinculo(ctx, actor, in.SucursalID)
	if err != nil {
		return Detalle{}, err
	}
	motivo := pgtype.Text{}
	if in.Bloqueado {
		texto, err := validacion.Texto("motivo", in.Motivo, maxMotivoBloqueo, true)
		if err != nil {
			return Detalle{}, validacion.Nuevo("motivo", "Escribe el motivo del bloqueo (máximo 300 caracteres)")
		}
		motivo = pgtype.Text{String: texto, Valid: true}
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		antes, err := q.CondicionParaCambio(ctx, db.CondicionParaCambioParams{ClienteID: id, SucursalID: suc, ProveedorID: prov})
		if database.NoEncontrado(err) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		// Sin cambios: desbloquear a quien no está bloqueado o repetir el mismo motivo.
		if (!in.Bloqueado && !antes.BloqueadoEn.Valid) || (in.Bloqueado && antes.MotivoBloqueo == motivo) {
			return nil
		}
		if err := q.CambiarBloqueoCliente(ctx, db.CambiarBloqueoClienteParams{
			ClienteID: id, SucursalID: suc, ProveedorID: prov, Motivo: motivo, UsuarioID: actor.UsuarioID,
		}); err != nil {
			return err
		}
		accion, datos := auditoria.ClienteDesbloqueado, map[string]any{"sucursal_id": suc, "motivo_anterior": antes.MotivoBloqueo.String}
		if in.Bloqueado {
			accion, datos = auditoria.ClienteBloqueado, map[string]any{"sucursal_id": suc, "motivo": motivo.String}
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: accion,
			Entidad: "cliente", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
		})
		return nil
	})
	if err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func entero32(v pgtype.Int4) any {
	if !v.Valid {
		return nil
	}
	return v.Int32
}

func entero64(v pgtype.Int8) any {
	if !v.Valid {
		return nil
	}
	return v.Int64
}
