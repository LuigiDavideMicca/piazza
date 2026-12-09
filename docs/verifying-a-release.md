# Verifying a release

From 0.8 the image piazza publishes is signed, says what it contains, and is built only after two vulnerability scans passed. This page is how anybody checks the first two without trusting the registry, and what the scans do and do not look at.

The image is `ghcr.io/luigidavidemicca/piazza`. A release `v0.8.0` writes the tags `0.8.0` and `0.8` and moves `latest`; `edge` is whatever was merged last. Images older than 0.8 carry no signature: for those there is nothing to verify.

You need [cosign](https://docs.sigstore.dev/cosign/system_config/installation/) 3.0 or later (the release signs with 3.1.5) and `jq`.

## The signature

```bash
cosign verify ghcr.io/luigidavidemicca/piazza:0.8.0 \
  --certificate-identity https://github.com/LuigiDavideMicca/piazza/.github/workflows/release.yml@refs/tags/v0.8.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

It prints `The cosign claims were validated` and the digest it checked, or it fails and exits 1. Write the tag twice, in the image and in the identity: that is what ties the image to the tag it says it is.

`latest` and `0.8` name the same image as the release they were moved by. To check one without knowing which release that was, accept any tag of this repository:

```bash
cosign verify ghcr.io/luigidavidemicca/piazza:latest \
  --certificate-identity-regexp '^https://github\.com/LuigiDavideMicca/piazza/\.github/workflows/release\.yml@refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

For `edge` the identity ends in `@refs/heads/main` in place of the tag.

A tag can be moved; a digest cannot. `cosign verify` prints the digest (`docker-manifest-digest`): to run exactly what you verified, put it in `.env`,

```ini
PIAZZA_IMAGE=ghcr.io/luigidavidemicca/piazza@sha256:...
```

and change it when you update. The signature is on the image for both machines together (amd64 and arm64), which is what a tag names and what `docker pull` records.

### What it proves, and what it does not

There is no signing key. When the release workflow runs, GitHub gives it a short-lived token that says which workflow, of which repository, at which tag; sigstore turns that into a certificate good for ten minutes, the image's digest is signed with it, and the signature is written in sigstore's public log. `cosign verify` checks all of that.

So a signature that verifies says: **this image was built by `.github/workflows/release.yml` of this repository, run on that tag, and nobody changed it since.** Somebody who got into the registry, or between you and it, cannot make one.

It does not say:

- that the code is free of bugs or of vulnerabilities. It says where the image came from, not what it is worth;
- that the workflow was honest. Whoever can push a tag to this repository can sign: the signature is as good as the repository's own protection;
- anything about what the build downloaded: the base images, the Go modules, the packages from npm. The next section lists them; it does not vouch for them;
- that building the same tag yourself gives the same bytes. The build is not reproducible.

## What is in the image

Each release has two lists of everything in the image - the packages of its system, what `node_modules` holds, the Go modules in the binary - as SPDX 2.3 in JSON, written by Syft: one for `linux/amd64` and one for `linux/arm64`. They are in two places.

**Attached to the image**, signed the same way, so the list cannot be swapped for another:

```bash
cosign verify-attestation ghcr.io/luigidavidemicca/piazza:0.8.0 --type spdxjson \
  --certificate-identity https://github.com/LuigiDavideMicca/piazza/.github/workflows/release.yml@refs/tags/v0.8.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  | jq -r '.payload' | base64 -d \
  | jq 'select(.predicate.name == "piazza-linux-amd64") | .predicate' > piazza.spdx.json
```

`piazza-linux-arm64` for the other. Then read it:

```bash
jq -r '.packages[] | "\(.name) \(.versionInfo)"' piazza.spdx.json | sort
jq -r '.packages[] | select(.name == "openssl") | .versionInfo' piazza.spdx.json
```

**On the release page**, as `piazza-0.8.0-linux-amd64.spdx.json` and `piazza-0.8.0-linux-arm64.spdx.json`, for whoever would rather download a file. A file on a release page is not signed: if it matters, compare it with the attested one.

```bash
diff <(jq -S . piazza-0.8.0-linux-amd64.spdx.json) <(jq -S . piazza.spdx.json) && echo same
```

A scanner of your own reads either (`trivy sbom piazza.spdx.json`, `grype sbom:piazza.spdx.json`), with today's database and not the release day's.

The list is what Syft could find: packages that say what they are. A file copied into the image with no package around it is not in it. piazza's own code is one line, not an inventory of its files.

## The scans before a release

`release.yml` builds nothing until `ci.yml` passed on the same commit, and `ci.yml` runs two scans among its checks.

**The Go code**: `govulncheck`, against the Go vulnerability database. It follows the calls: a vulnerability in a function piazza reaches, in a dependency or in Go's own library, fails the run; one in a module that is only present does not. `bun scripts/govulncheck.ts` runs the same check on your machine, with `govulncheck` installed.

**The image**: Trivy, on the image built by the same Dockerfile as the release: the packages of the system it is built on (Debian), the Go binary, and `node_modules`. Anything **HIGH or CRITICAL that has a fix** fails the run. One with no fix yet is printed in the log and does not fail it: there is nothing to build differently, and a list of exceptions that grows every week is a list nobody reads. That is a choice, and it means an image can ship with a known HIGH that Debian has not fixed. The log of the run names each one.

What neither does:

- they know published vulnerabilities, not unknown ones, and nothing about piazza's own logic. The probes in `probes/` are for that, and they are not a proof either;
- MEDIUM and LOW findings in the image are not looked at;
- the TypeScript that is bundled for the browser is scanned as packages in `node_modules`, not by following calls;
- they run when something is pushed. A vulnerability published after a release is not found until the next run: an image that passed in March is not known to be clean in June. Scan the list above with today's database, or update;
- Trivy's database is downloaded at each run, so the same commit can pass one day and fail the next. That is the database doing its work.

## The exceptions

Both scans read a list of exceptions, and both lists are meant to be empty:

- [`.github/vuln-allowlist/govulncheck.txt`](../.github/vuln-allowlist/govulncheck.txt): one line each, `GO-YYYY-NNNN`, a date, a reason;
- [`.github/vuln-allowlist/trivy.yaml`](../.github/vuln-allowlist/trivy.yaml): an `id`, a `statement`, an `expired_at`.

An entry needs all three - which one, why piazza ships with it, the day to look again - and when the date has passed it excuses nothing: the check fails until somebody looked. For the Go list the script enforces all three and stops on a line that lacks one. For the image, Trivy enforces the date; the reason is asked of whoever reviews the change. Both files are in the repository, so what a release was allowed to ship with is in its tag, with who allowed it and when in the history.

## What the workflows themselves run

A workflow that signs is worth what it runs. Every GitHub Action in `ci.yml` and `release.yml` is named by the full hash of a commit, with its version in a comment beside it, never by a tag such as `v4` that its owner - or whoever took the owner's account - can point somewhere else. Trivy and Syft are taken by the digest of their image, `govulncheck` and cosign at a fixed version whose checksum is checked when it is installed. Each job is given only the permissions it uses: one may push the image and ask for the signing token, another may add files to a release, none may do both.

Not pinned, so that you know:

- the images the Dockerfile builds on (`golang`, `oven/bun`) are named by tag. A rebuild takes their current state, security updates included, and what was taken is in the list above;
- the Postgres and MinIO that the tests run against are named by tag. They are not in the image;
- updating a pin is done by hand, reading what changed. Nothing does it automatically.
