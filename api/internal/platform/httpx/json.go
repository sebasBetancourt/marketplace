// Package httpx tiene utilidades HTTP sin reglas de negocio.
package httpx

import (
	"encoding/json"
	"log/slog"
	"net/http"
)

// ErrorBody es el formato único de error de la API:
//
//	{"error": {"code": "db_no_disponible", "message": "..."}}
//
// code es estable y lo usan los frontends; message es para humanos.
type ErrorBody struct {
	Error ErrorDetail `json:"error"`
}

type ErrorDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		// El status ya salió; solo queda dejar constancia.
		slog.Error("no se pudo escribir la respuesta JSON", "error", err)
	}
}

func WriteError(w http.ResponseWriter, status int, code, message string) {
	WriteJSON(w, status, ErrorBody{Error: ErrorDetail{Code: code, Message: message}})
}
