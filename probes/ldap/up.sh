#!/usr/bin/env bash
# An OpenLDAP for probes/ldap.ts and the Go tests: a CA and a certificate for
# 127.0.0.1 made here, the people of seed.ldif, ldaps on 127.0.0.1:6636 and
# StartTLS on 127.0.0.1:6389. Prints the CA file's path; LDAP_CA_FILE takes it.
#   probes/ldap/up.sh [name]     start (name: piazza-ldap)
#   docker rm -f piazza-ldap     stop
set -euo pipefail
# Git Bash would read /CN=... as a path
export MSYS_NO_PATHCONV=1
name="${1:-piazza-ldap}"
here="$(cd "$(dirname "$0")" && pwd)"
dir="$(mktemp -d)"
# and on Windows the programs below are told the path as Windows writes it
if command -v cygpath > /dev/null; then dir="$(cygpath -m "$dir")"; fi
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=piazza probe CA" \
  -keyout "$dir/ca.key" -out "$dir/ca.crt" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" -keyout "$dir/ldap.key" -out "$dir/ldap.csr" 2>/dev/null
printf "subjectAltName=DNS:localhost,IP:127.0.0.1\n" > "$dir/san.ext"
openssl x509 -req -in "$dir/ldap.csr" -CA "$dir/ca.crt" -CAkey "$dir/ca.key" -CAcreateserial -days 2 \
  -extfile "$dir/san.ext" -out "$dir/ldap.crt" 2>/dev/null
mkdir -p "$dir/ldif" && cp "$here/seed.ldif" "$dir/ldif/50-seed.ldif"
chmod -R a+rX "$dir"
# osixia/openldap 1.5.0, by digest: the image is not rebuilt under this name
docker run -d --name "$name" --cpus 0.5 \
  -p 127.0.0.1:6389:389 -p 127.0.0.1:6636:636 \
  -e LDAP_DOMAIN=example.test -e LDAP_ADMIN_PASSWORD=admin-secret-1 \
  -e LDAP_TLS_CRT_FILENAME=ldap.crt -e LDAP_TLS_KEY_FILENAME=ldap.key -e LDAP_TLS_CA_CRT_FILENAME=ca.crt \
  -e LDAP_TLS_VERIFY_CLIENT=never \
  -v "$dir/ldap.crt:/container/service/slapd/assets/certs/ldap.crt" \
  -v "$dir/ldap.key:/container/service/slapd/assets/certs/ldap.key" \
  -v "$dir/ca.crt:/container/service/slapd/assets/certs/ca.crt" \
  -v "$dir/ldif:/container/service/slapd/assets/config/bootstrap/ldif/custom" \
  osixia/openldap@sha256:18742e9c449c9c1afe129d3f2f3ee15fb34cc43e5f940a20f3399728f41d7c28 \
  --copy-service > /dev/null
for i in $(seq 1 60); do
  # read whole, then looked at: with pipefail, grep -q leaving early would fail the
  # search it answered (SIGPIPE), and the wait would run out on a directory that is up
  found="$(docker exec "$name" ldapsearch -x -H ldap://localhost -b ou=people,dc=example,dc=test -D cn=admin,dc=example,dc=test -w admin-secret-1 "(uid=ada)" uid 2>/dev/null || true)"
  if grep -q "uid: ada" <<< "$found"; then
    echo "$dir/ca.crt"
    exit 0
  fi
  sleep 2
done
docker logs "$name" | tail -30 >&2
exit 1
