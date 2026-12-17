package clientes

// Importación de clientes por CSV a una sucursal (docs/plan-fase2-clientes.md,
// sección 5). Plantilla propia mientras no haya un archivo de Siscontri.
//
// Por fila: se busca la ferretería por tipo y número de documento y, si no, por
// teléfono. Si existe, se completan los datos vacíos (no se pisa lo lleno) y se
// vincula a la sucursal; si no, se crea. Las condiciones se fijan en la
// sucursal. No se crean cuentas: cada ferretería entra con su invitación (D10).
//
// La vista previa ejecuta exactamente lo mismo dentro de una transacción que se
// deshace al final: lo que muestra es lo que pasaría. Aplicar es todo o nada.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/csvx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const maxFilasImportacion = 2000

// ColumnasImportacion: la plantilla (en este orden).
var ColumnasImportacion = []string{
	"tipo_documento", "numero", "dv", "tipo_persona", "razon_social", "nombre_comercial", "responsabilidades",
	"municipio", "direccion", "telefono", "email", "email_facturacion", "forma_pago", "plazo_dias", "cupo",
}

const (
	AccionCrear      = "crear"
	AccionVincular   = "vincular"
	AccionActualizar = "actualizar"
	AccionError      = "error"
)

type FilaImportacionClientes struct {
	Fila        int     `json:"fila"`
	RazonSocial string  `json:"razon_social"`
	Documento   *string `json:"documento"`
	// crear | vincular (ya existía en S.T.A.R) | actualizar (ya era cliente de la sucursal) | error
	Accion string `json:"accion"`
	// Campos vacíos que se completan con el archivo.
	Cambios []string `json:"cambios"`
	// "A crédito · 30 días", "De contado"; null si el archivo no las trae.
	Condiciones *string  `json:"condiciones"`
	Avisos      []string `json:"avisos"`
	Error       *string  `json:"error"`
}

type ResumenImportacion struct {
	Crear      int `json:"crear"`
	Vincular   int `json:"vincular"`
	Actualizar int `json:"actualizar"`
	Errores    int `json:"errores"`
}

type VistaImportacionClientes struct {
	Filas    []FilaImportacionClientes `json:"filas"`
	Resumen  ResumenImportacion        `json:"resumen"`
	Aplicada bool                      `json:"aplicada"`
}

// fila ya leída y validada del archivo.
type filaCliente struct {
	doc              *documento.Documento
	tipoPersona      string
	razonSocial      string
	nombreComercial  string
	responsabilidad  []string // nil = no viene
	municipio        *db.Municipio
	direccion        string
	telefono         string // E.164; "" = no viene
	email            string
	emailFacturacion string
	formaPago        string // "" = no viene
	plazo            *int32
	cupo             *int64
}

var errDeshacer = errors.New("vista previa: se deshace")

// Importar lee el CSV y muestra (o aplica) qué pasaría con cada fila.
func (s *Service) Importar(ctx context.Context, actor auth.Sesion, sucursalID *int64, autorizado bool, r io.Reader, aplicar bool, m auth.Meta) (VistaImportacionClientes, error) {
	if actor.ProveedorID == nil {
		return VistaImportacionClientes{}, validacion.Nuevo("csv", "Solo una distribuidora importa sus clientes")
	}
	prov := *actor.ProveedorID
	suc, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return VistaImportacionClientes{}, err
	}
	if !autorizado {
		return VistaImportacionClientes{}, validacion.Nuevo("autorizado", "Confirma que las ferreterías autorizaron el registro de sus datos")
	}
	t, err := csvx.Leer(r, maxFilasImportacion)
	if err != nil {
		return VistaImportacionClientes{}, err
	}
	for _, c := range []string{"razon_social", "telefono"} {
		if !t.Tiene(c) {
			return VistaImportacionClientes{}, validacion.Nuevof("csv", "Falta la columna %s. Descarga la plantilla para ver las columnas.", c)
		}
	}

	vista := VistaImportacionClientes{}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		plazoDefecto, err := q.PlazoCreditoDeSucursal(ctx, suc)
		if err != nil {
			return err
		}
		creadaEn := map[int64]int{} // ferretería creada por el archivo → fila
		for n, rec := range t.Filas {
			res := FilaImportacionClientes{Fila: n + 2, RazonSocial: t.Campo(rec, "razon_social"), Cambios: []string{}, Avisos: []string{}}
			if vacia(rec) {
				continue
			}
			f, avisos, err := s.leerFila(ctx, q, t, rec)
			res.Avisos = append(res.Avisos, avisos...)
			if f.doc != nil {
				texto := f.doc.Texto()
				res.Documento = &texto
			}
			if err == nil {
				err = s.aplicarFila(ctx, q, actor, prov, suc, plazoDefecto, f, &res, creadaEn)
			}
			if err != nil {
				if v, ok := validacion.Como(err); ok {
					msg := v.Mensaje
					res.Accion, res.Error = AccionError, &msg
				} else {
					return err
				}
			}
			switch res.Accion {
			case AccionCrear:
				vista.Resumen.Crear++
			case AccionVincular:
				vista.Resumen.Vincular++
			case AccionActualizar:
				vista.Resumen.Actualizar++
			default:
				vista.Resumen.Errores++
			}
			vista.Filas = append(vista.Filas, res)
		}
		if len(vista.Filas) == 0 {
			return validacion.Nuevo("csv", "El CSV no tiene filas")
		}
		if !aplicar || vista.Resumen.Errores > 0 {
			return errDeshacer
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: auditoria.ClientesImportados,
			Entidad: "sucursal", EntidadID: &suc, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"crear": vista.Resumen.Crear, "vincular": vista.Resumen.Vincular, "actualizar": vista.Resumen.Actualizar},
		})
		return nil
	})
	switch {
	case errors.Is(err, errDeshacer):
		if aplicar {
			return vista, validacion.Nuevo("csv", "Hay filas con error; no se aplicó nada. Corrígelas y vuelve a subir el archivo.")
		}
		return vista, nil
	case err != nil:
		return VistaImportacionClientes{}, err
	}
	vista.Aplicada = true
	return vista, nil
}

func vacia(rec []string) bool {
	for _, c := range rec {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

var tiposPorNombre = map[string]documento.Tipo{
	"31": documento.NIT, "nit": documento.NIT,
	"13": documento.Cedula, "cc": documento.Cedula, "cedula": documento.Cedula, "cedula de ciudadania": documento.Cedula,
	"22": documento.CedulaExtranjeria, "ce": documento.CedulaExtranjeria, "cedula de extranjeria": documento.CedulaExtranjeria,
	"41": documento.Pasaporte, "pasaporte": documento.Pasaporte, "pa": documento.Pasaporte,
	"42": documento.DocumentoExtranjero, "documento extranjero": documento.DocumentoExtranjero,
	"47": documento.PEP, "pep": documento.PEP,
	"48": documento.PPT, "ppt": documento.PPT,
}

// "900123456-7" o 9 dígitos que empiezan por 8 o 9: casi siempre un NIT.
var pareceNIT = regexp.MustCompile(`^[89]\d{8}$`)

func soloDigitos(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
}

// leerFila valida una fila. Los errores son de validación (se muestran en la fila).
func (s *Service) leerFila(ctx context.Context, q *db.Queries, t *csvx.Tabla, rec []string) (filaCliente, []string, error) {
	var f filaCliente
	var avisos []string
	campo := func(c string) string { return t.Campo(rec, c) }

	textos := []struct {
		nombre string
		valor  *string
		maximo int
	}{
		{"razon_social", &f.razonSocial, maxRazonSocial},
		{"nombre_comercial", &f.nombreComercial, maxNombreComercial},
		{"direccion", &f.direccion, maxDireccion},
		{"email", &f.email, maxEmail},
		{"email_facturacion", &f.emailFacturacion, maxEmail},
	}
	for _, c := range textos {
		v, err := validacion.Texto(c.nombre, campo(c.nombre), c.maximo, false)
		if err != nil {
			return f, avisos, err
		}
		*c.valor = v
	}
	for _, e := range []*string{&f.email, &f.emailFacturacion} {
		*e = strings.ToLower(*e)
		if *e != "" && !strings.Contains(*e, "@") {
			return f, avisos, validacion.Nuevof("email", "Email inválido: %s", *e)
		}
	}

	if tel := campo("telefono"); tel != "" {
		n, err := s.auth.NormalizarTelefono(tel)
		if err != nil {
			return f, avisos, validacion.Nuevof("telefono", "Teléfono inválido: %s", tel)
		}
		f.telefono = n
	}

	// Documento
	numero, tipoTexto := campo("numero"), sinTildes(strings.TrimSpace(campo("tipo_documento")))
	if numero != "" {
		tipo, ok := tiposPorNombre[tipoTexto]
		switch {
		case tipoTexto == "":
			if strings.Contains(numero, "-") || pareceNIT.MatchString(soloDigitos(numero)) {
				tipo = documento.NIT
				avisos = append(avisos, "Sin tipo de documento: lo tomamos como NIT. Revísalo.")
			} else {
				return f, avisos, validacion.Nuevo("tipo_documento", "Falta el tipo de documento (NIT, CC, CE, pasaporte…)")
			}
		case !ok:
			return f, avisos, validacion.Nuevof("tipo_documento", "Tipo de documento desconocido: %s", campo("tipo_documento"))
		}
		var dv *int
		if v := campo("dv"); v != "" {
			n, err := strconv.Atoi(v)
			if err != nil {
				return f, avisos, validacion.Nuevo("dv", "El dígito de verificación debe ser un número")
			}
			dv = &n
		}
		d, err := documento.Normalizar(tipo, numero, dv, "numero")
		if err != nil {
			return f, avisos, err
		}
		f.doc = &d
	}

	switch tp := sinTildes(strings.TrimSpace(campo("tipo_persona"))); tp {
	case "":
	case "juridica", "j", "empresa":
		f.tipoPersona = "juridica"
	case "natural", "n":
		f.tipoPersona = "natural"
	default:
		return f, avisos, validacion.Nuevof("tipo_persona", "Tipo de persona desconocido: %s (usa juridica o natural)", campo("tipo_persona"))
	}
	if f.tipoPersona == "juridica" && f.doc != nil && f.doc.Tipo != documento.NIT {
		return f, avisos, validacion.Nuevo("tipo_documento", "Una persona jurídica se identifica con NIT")
	}

	if v := campo("responsabilidades"); v != "" {
		partes := strings.FieldsFunc(v, func(r rune) bool { return r == ';' || r == '|' || r == ',' || r == ' ' })
		rs, err := documento.NormalizarResponsabilidades(partes)
		if err != nil {
			return f, avisos, err
		}
		if !slices.Equal(rs, []string{"R-99-PN"}) {
			f.responsabilidad = rs
		}
	}

	if v := campo("municipio"); v != "" {
		mpio, err := municipioDe(ctx, q, v)
		if err != nil {
			return f, avisos, err
		}
		f.municipio = &mpio
	}

	switch fp := sinTildes(strings.TrimSpace(campo("forma_pago"))); fp {
	case "":
	case "contado":
		f.formaPago = "contado"
	case "credito":
		f.formaPago = "credito"
	default:
		return f, avisos, validacion.Nuevof("forma_pago", "Forma de pago desconocida: %s (usa contado o credito)", campo("forma_pago"))
	}
	if v := soloDigitos(campo("plazo_dias")); v != "" {
		n, err := strconv.ParseInt(v, 10, 32)
		if err != nil {
			return f, avisos, validacion.Nuevo("plazo_dias", "Plazo inválido")
		}
		p := int32(n)
		f.plazo = &p
	}
	if v := soloDigitos(campo("cupo")); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			return f, avisos, validacion.Nuevo("cupo", "Cupo inválido")
		}
		f.cupo = &n
	}
	if f.formaPago == "" && (f.plazo != nil || f.cupo != nil) {
		f.formaPago = "credito"
	}
	return f, avisos, nil
}

// municipioDe: código DANE, nombre ("Pasto") o nombre y departamento ("La Unión, Nariño").
func municipioDe(ctx context.Context, q *db.Queries, texto string) (db.Municipio, error) {
	texto = strings.TrimSpace(texto)
	if d := soloDigitos(texto); d == texto && (len(d) == 5 || len(d) == 4) {
		if len(d) == 4 {
			d = "0" + d
		}
		m, err := q.ObtenerMunicipio(ctx, d)
		if database.NoEncontrado(err) {
			return m, validacion.Nuevof("municipio", "No existe el municipio con código %s", d)
		}
		return m, err
	}
	nombre, dep, _ := strings.Cut(texto, ",")
	ms, err := q.MunicipiosPorNombre(ctx, db.MunicipiosPorNombreParams{
		Nombre: sinTildes(strings.TrimSpace(nombre)), Departamento: sinTildes(strings.TrimSpace(dep)),
	})
	if err != nil {
		return db.Municipio{}, err
	}
	switch len(ms) {
	case 0:
		return db.Municipio{}, validacion.Nuevof("municipio", "No encontramos el municipio %q. Revisa cómo está escrito o usa el código DANE", texto)
	case 1:
		return ms[0], nil
	default:
		return db.Municipio{}, validacion.Nuevof("municipio",
			"Hay varios municipios llamados %q. Escribe también el departamento (\"%s, %s\") o el código DANE", texto, ms[0].Nombre, ms[0].Departamento)
	}
}

func (s *Service) aplicarFila(ctx context.Context, q *db.Queries, actor auth.Sesion, prov, suc int64, plazoDefecto int32,
	f filaCliente, res *FilaImportacionClientes, creadaEn map[int64]int) error {
	// Buscar: por documento y, si no, por teléfono.
	var id int64
	encontrada := false
	if f.doc != nil {
		v, err := q.ClientePorDocumento(ctx, db.ClientePorDocumentoParams{TipoDocumento: texto(string(f.doc.Tipo)), Nit: texto(f.doc.Numero)})
		switch {
		case err == nil:
			id, encontrada = v, true
		case !database.NoEncontrado(err):
			return err
		}
	}
	if !encontrada && f.telefono != "" {
		v, err := q.ClientePorTelefono(ctx, f.telefono)
		switch {
		case err == nil:
			id, encontrada = v, true
		case !database.NoEncontrado(err):
			return err
		}
	}

	if !encontrada {
		switch {
		case f.razonSocial == "":
			return validacion.Nuevo("razon_social", "Falta la razón social para crear la ferretería")
		case f.telefono == "":
			return validacion.Nuevo("telefono", "Falta el teléfono para crear la ferretería")
		case f.direccion == "":
			return validacion.Nuevo("direccion", "Falta la dirección para crear la ferretería")
		case f.municipio == nil:
			return validacion.Nuevo("municipio", "Falta el municipio para crear la ferretería")
		}
		nuevo, err := q.CrearCliente(ctx, db.CrearClienteParams{
			RazonSocial: f.razonSocial, Ciudad: f.municipio.Nombre, Direccion: f.direccion, Telefono: f.telefono,
		})
		if err != nil {
			return err
		}
		id = nuevo
		creadaEn[id] = res.Fila
		res.Accion = AccionCrear
	} else if fila, ok := creadaEn[id]; ok {
		res.Avisos = append(res.Avisos, fmt.Sprintf("Es la misma ferretería de la fila %d", fila))
	}

	// Completar lo vacío.
	actual, err := q.FiscalDeCliente(ctx, id)
	if err != nil {
		return err
	}
	p := db.CompletarFiscalClienteParams{ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}}
	cambio := func(nombre string) { res.Cambios = append(res.Cambios, nombre) }
	if f.tipoPersona != "" && !actual.TipoPersona.Valid {
		p.TipoPersona = texto(f.tipoPersona)
		cambio("tipo_persona")
	}
	if f.doc != nil {
		if !actual.Nit.Valid {
			p.TipoDocumento, p.Nit = texto(string(f.doc.Tipo)), texto(f.doc.Numero)
			if f.doc.DV != nil {
				p.Dv = pgtype.Int2{Int16: int16(*f.doc.DV), Valid: true}
			}
			cambio("documento")
		} else if actual.Nit.String != f.doc.Numero || actual.TipoDocumento.String != string(f.doc.Tipo) {
			res.Avisos = append(res.Avisos, fmt.Sprintf("El documento del archivo (%s) no coincide con el registrado (%s); se deja el registrado",
				f.doc.Texto(), actual.Nit.String))
		}
	}
	if f.nombreComercial != "" && !actual.NombreComercial.Valid {
		p.NombreComercial = texto(f.nombreComercial)
		cambio("nombre_comercial")
	}
	if f.responsabilidad != nil && slices.Equal(actual.Responsabilidades, []string{"R-99-PN"}) {
		p.Responsabilidades = f.responsabilidad
		cambio("responsabilidades")
	}
	if f.municipio != nil && !actual.MunicipioCodigo.Valid {
		p.MunicipioCodigo, p.Ciudad = texto(f.municipio.Codigo), texto(f.municipio.Nombre)
		cambio("municipio")
	}
	if f.email != "" && !actual.Email.Valid {
		p.Email = texto(f.email)
		cambio("email")
	}
	if f.emailFacturacion != "" && !actual.EmailFacturacion.Valid {
		p.EmailFacturacion = texto(f.emailFacturacion)
		cambio("email_facturacion")
	}
	if len(res.Cambios) > 0 {
		if err := q.CompletarFiscalCliente(ctx, p); err != nil {
			if r, ok := database.ViolacionUnica(err); ok && r == "clientes_documento_key" {
				return validacion.Nuevo("numero", "Ese documento ya es de otra ferretería")
			}
			return err
		}
	}
	if res.Accion == AccionCrear {
		// En una creada, todo lo del archivo es "nuevo": no se listan los campos.
		res.Cambios = []string{}
	}

	// Vincular a la sucursal.
	if res.Accion != AccionCrear {
		_, err := q.CondicionParaCambio(ctx, db.CondicionParaCambioParams{ClienteID: id, SucursalID: suc, ProveedorID: prov})
		switch {
		case err == nil:
			res.Accion = AccionActualizar
		case database.NoEncontrado(err):
			res.Accion = AccionVincular
		default:
			return err
		}
	}
	if err := q.VincularClienteProveedor(ctx, db.VincularClienteProveedorParams{
		ProveedorID: prov, SucursalID: suc, ClienteID: id, Origen: db.OrigenClienteManual,
		CreadoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
	}); err != nil {
		return err
	}

	// Condiciones en la sucursal: son del módulo Cartera (docs/plan-fase3-cartera.md, D10).
	if f.formaPago != "" && !actor.Puede(auth.PermCarteraGestionar) {
		res.Avisos = append(res.Avisos, "Las condiciones de pago no se fijaron: necesitas el permiso de Cartera")
	} else if f.formaPago != "" {
		c, err := armarCondiciones(f.formaPago, f.plazo, f.cupo, plazoDefecto)
		if err != nil {
			return err
		}
		c.ClienteID, c.SucursalID, c.ProveedorID = id, suc, prov
		if err := q.ActualizarCondiciones(ctx, c); err != nil {
			return err
		}
		resumen := "De contado"
		if c.FormaPago == "credito" {
			resumen = fmt.Sprintf("A crédito · %d días", c.PlazoDias.Int32)
		}
		res.Condiciones = &resumen
	}
	return nil
}
