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
# it asks nothing it can work out, and can be run again to update. An
# existing .env is kept as it is. The compose file and the Caddyfile are
# replaced only while they are as this script left them: one that was edited
# by hand stays, and the new one is put beside it as <name>.new. Before an
# update the database is dumped to backups/.
set -eu

# The compose file and the Caddyfile come from the release this script
# belongs to, not from main: the image it starts is :latest, which follows
# the tags, and files from a main that has moved on can name what that image
# does not have yet. Changed with each release.
REF="${PIAZZA_REF:-v0.5.1}"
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

# a fingerprint of a file, by whatever this machine has for it
sum() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  elif command -v openssl >/dev/null 2>&1; then openssl dgst -sha256 "$1" | sed 's/.* //'
  else cksum "$1" | cut -d' ' -f1
  fi
}

# install NAME: put the release's file in place, unless the one here was
# changed by hand since this script last wrote it. What it wrote is
# remembered in .piazza/, as a fingerprint.
KEPT=""
install() {
  mkdir -p .piazza
  fetch "$1" ".piazza/$1.fetched"
  new="$(sum ".piazza/$1.fetched")"
  if [ ! -f "$1" ]; then
    mv ".piazza/$1.fetched" "$1"
  elif [ "$(sum "$1")" = "$new" ]; then
    rm ".piazza/$1.fetched"
  elif [ -f ".piazza/$1.sum" ] && [ "$(sum "$1")" = "$(cat ".piazza/$1.sum")" ]; then
    # as this script left it: nobody's work is lost by replacing it
    mv ".piazza/$1.fetched" "$1"
  elif [ ! -f ".piazza/$1.sum" ] && [ "${PIAZZA_KEEP:-}" != "1" ]; then
    # from an installer older than this memory: replaced as it always was,
    # with the one that was here kept beside it
    cp "$1" "$1.before-$REF"
    mv ".piazza/$1.fetched" "$1"
    say "piazza: $1 was replaced; the one that was here is $1.before-$REF"
  else
    mv ".piazza/$1.fetched" "$1.new"
    KEPT="$KEPT $1"
    say "piazza: $1 was changed by hand and is kept; this release's is $1.new"
    return
  fi
  printf '%s
' "$new" > ".piazza/$1.sum"
}

# an update, not a first install: what the database holds is put aside
# before anything is replaced, so that a release that goes wrong can be
# walked back to the minute before it
if [ -f .env ] && [ -f docker-compose.yml ] && [ -z "$(docker compose ps -q db 2>/dev/null)" ]; then
  say "piazza: the database is not running, so nothing was put aside before this update"
elif [ -f .env ] && [ -f docker-compose.yml ]; then
  mkdir -p backups
  STAMP="before-$REF-$(date +%Y%m%d-%H%M%S)"
  if docker compose exec -T db pg_dump -U piazza -d piazza --format=custom > "backups/piazza-$STAMP.dump.part" 2>/dev/null; then
    mv "backups/piazza-$STAMP.dump.part" "backups/piazza-$STAMP.dump"
    say "piazza: the database as it is now is in backups/piazza-$STAMP.dump"
    # and the files, when the app is there to read them: a release that goes
    # wrong is walked back with both or with neither
    if docker compose exec -T app tar -czf - -C /data uploads > "backups/piazza-$STAMP.files.tar.gz.part" 2>/dev/null; then
      mv "backups/piazza-$STAMP.files.tar.gz.part" "backups/piazza-$STAMP.files.tar.gz"
      say "piazza: and the files in backups/piazza-$STAMP.files.tar.gz"
    else
      rm -f "backups/piazza-$STAMP.files.tar.gz.part"
      say "piazza: the files could not be copied (the app is not running): only the database was put aside"
    fi
  else
    rm -f "backups/piazza-$STAMP.dump.part"
    [ "${PIAZZA_NO_BACKUP:-}" = "1" ] || die "the database could not be dumped before the update, and nothing was changed. To update without a backup: PIAZZA_NO_BACKUP=1"
  fi
fi

say "piazza: fetching the compose file"
install docker-compose.yml
install Caddyfile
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
  # a key of its own for what the database keeps sealed, from the first day:
  # the example has the line commented, for the installs that came before it
  sed "s|^# DATA_KEY=.*|DATA_KEY=$(secret 32)|" .env > .env.tmp && mv .env.tmp .env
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
if [ -n "$KEPT" ]; then
  say ""
  say "Kept as you edited them:$KEPT. Compare each with its .new: a release may"
  say "name settings the old file does not pass to the app."
fi
