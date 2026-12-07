module piazza

go 1.27.0

tool github.com/LuigiDavideMicca/borgo/cmd/borgogen

// run `go mod tidy` to fetch the borgo module at its latest version.
// to develop against a local borgo checkout instead, uncomment:
// replace github.com/LuigiDavideMicca/borgo => ../borgo

require (
	github.com/LuigiDavideMicca/borgo v1.2.0
	github.com/jackc/pgx/v5 v5.13.0
	golang.org/x/image v0.48.0
)

require (
	github.com/jackc/pgpassfile v1.0.0 // indirect
	github.com/jackc/pgservicefile v0.0.0-20240606120523-5a60cdf6a761 // indirect
	github.com/jackc/puddle/v2 v2.2.4 // indirect
	golang.org/x/mod v0.43.0 // indirect
	golang.org/x/sync v0.25.0 // indirect
	golang.org/x/text v0.44.0 // indirect
	golang.org/x/tools v0.53.0 // indirect
)
