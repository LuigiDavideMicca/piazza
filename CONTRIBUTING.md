# Contributing

Thank you for looking. piazza is small on purpose: one Go package of routes, a handful of pages, no client state library, no ORM.

## Run it

[README.md](README.md#develop-it) has the four commands. `bun run doctor` says what is wrong with a machine.

## Before a pull request

```bash
gofmt -l api db main.go      # prints nothing
go vet ./...
bunx tsc --noEmit -p .
bun run build
```

and the probes that touch what you changed, against a running app (the README says how to start it for them). A change to who may see or do something comes with a probe that fails without it: the probes are the tests, and they attack the app from outside on purpose.

## How the code is written

- **Permissions are decided in Go, in the handler, from the database.** `api/perm.go` is the one place a role is read. A page hiding a button is a courtesy, never the rule.
- **A refusal says what to do next**, in the words a person would use. Errors are `{error, field}`.
- **Comments say why, not what.** If a line needs a comment to say what it does, rewrite the line.
- **No new dependency** without a reason that survives the question "could the standard library do this". The Go half has one, the Postgres driver.
- **Everything an operator may turn is an environment variable** declared in `env.ts`, documented in `docs/configuration.md`, and refused by name when malformed.
- Migrations are numbered files in `db/migrations/`, each run once in a transaction. Never edit one that has shipped.

## What to work on

"What it does not do" in the README is the honest list. Threads, email notifications for what was missed, and translations are the ones people ask for first. Open an issue before starting something large, so nobody builds what will not be merged.

## Licence

By contributing you agree that your contribution is licensed under the [AGPL-3.0](LICENSE), like the rest.
