## What this changes

<!-- and why: the situation it is for -->

## How it was checked

- [ ] `gofmt -l api db main.go` prints nothing, `go vet ./...` and `bunx tsc --noEmit -p .` pass
- [ ] `bun run build`
- [ ] the probes that touch this, against a running app
- [ ] a change to who may see or do something comes with a probe that fails without it
- [ ] a new variable is in `env.ts`, `.env.example`, `docker-compose.yml` and `docs/configuration.md`
