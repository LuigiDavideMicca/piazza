#!/bin/sh
# piazza, installed: a directory with a compose file, a .env with fresh
# secrets, and the app running.
#
#   curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh
#
# with a domain whose dns already points at this machine, https included:
#
#   curl -fsSL .../install.sh | PIAZZA_DOMAIN=chat.example.com sh
#
# it asks nothing it can work out, overwrites nothing that exists, and can be
# run again to update: an existing .env is kept as it is.
set -eu

# The compose file and the Caddyfile come from the release this script
# belongs to, not from main: the image it starts is :latest, which follows
# the tags, and files from a main that has moved on can name what that image
# does not have yet. Changed with each release.
REF="${PIAZZA_REF:-v0.3.0}"
REPO="${PIAZZA_REPO:-https://raw.githubusercontent.com/LuigiDavideMicca/piazza/$REF}"
DIR="${PIAZZA_DIR:-piazza}"
DOMAIN="${PIAZZA_DOMAIN:-}"

say() { printf '%s\n' "$*"; }
die() { printf 'piazza: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "docker is not installed: https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "docker compose is missing: it ships with docker engine 20.10 and later"
docker info >/dev/null 2>&1 || die "docker is installed but not running, or this user may not use it"

secret() {
  # 48 characters from the kernel, with nothing a shell or a url would trip on
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

mkdir -p "$DIR"
cd "$DIR"

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$REPO/$1" -o "$2"
  else
    wget -qO "$2" "$REPO/$1"
  fi
}

say "piazza: fetching the compose file"
fetch docker-compose.yml docker-compose.yml
fetch Caddyfile Caddyfile
fetch .env.example .env.example

if [ -f .env ]; then
  say "piazza: .env is already here and is kept as it is"
  DOMAIN="$(sed -n 's/^PIAZZA_DOMAIN=//p' .env | head -n 1)"
else
  # asked only when somebody is there to answer: piped into sh there is no
  # stdin, but there may be a terminal
  if [ -z "$DOMAIN" ] && [ -t 1 ] && [ -r /dev/tty ]; then
    say ""
    say "A domain whose dns already points at this machine gets https, by itself."
    printf 'Domain (leave empty to run on http://localhost:3000 for now): '
    read -r DOMAIN </dev/tty || DOMAIN=""
  fi

  set_var() {
    # set_var NAME VALUE: fill the line the example left empty
    sed "s|^$1=.*|$1=$2|" .env > .env.tmp && mv .env.tmp .env
  }

  cp .env.example .env
  chmod 600 .env
  set_var SESSION_SECRET "$(secret 32)"
  set_var POSTGRES_PASSWORD "$(secret 24)"
  if [ -n "$DOMAIN" ]; then
    set_var PIAZZA_DOMAIN "$DOMAIN"
    set_var PUBLIC_URL "https://$DOMAIN"
    set_var SESSION_SECURE 1
    set_var PIAZZA_BIND 127.0.0.1
  else
    set_var PUBLIC_URL "http://localhost:3000"
  fi
  # sed writes a new file each time, and a new file is readable by everybody
  chmod 600 .env
  say "piazza: wrote .env with fresh secrets"
fi

PROFILES="--profile backup"
[ -n "$DOMAIN" ] && PROFILES="$PROFILES --profile https"

say "piazza: pulling and starting"
# shellcheck disable=SC2086
docker compose $PROFILES pull --quiet
# shellcheck disable=SC2086
docker compose $PROFILES up -d

say ""
if [ -n "$DOMAIN" ]; then
  say "piazza is starting at https://$DOMAIN"
  say "The certificate takes a few seconds the first time."
else
  say "piazza is starting at http://localhost:3000"
fi
say ""
say "The first account created is the admin of this instance: create it now."
say "Everything else is in $(pwd)/.env - mail, who may sign up, limits."
say "After changing it:  docker compose $PROFILES up -d"
say "To update piazza:   run this installer again, or"
say "                    docker compose $PROFILES pull && docker compose $PROFILES up -d"
say "A dump of the database is written to $(pwd)/backups every night."
