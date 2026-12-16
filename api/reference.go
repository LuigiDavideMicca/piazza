package api

import (
	_ "embed"
	"net/http"
)

// The api described for whoever writes a script against it: every route,
// what it takes and gives back, and whether a token reaches it. It is
// written by scripts/openapi.ts from what borgogen read of the handlers and
// from api/tokenroutes.go, so it cannot say what the code does not; bun test
// fails when it is older than either. docs/api-reference.md is the same, in
// words.
//
//go:embed openapi.json
var reference []byte

// Open to anybody, as the source it is written from is: it describes what
// is there to call, and opens none of it.
//
//borgo:route GET /api/openapi.json
func apiReference(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	w.Write(reference)
}
