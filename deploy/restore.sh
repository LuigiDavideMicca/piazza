#!/bin/sh
# Put a backup back. Run from the directory with docker-compose.yml.
#
#   sh restore.sh [-i key.txt | -p passphrase.txt] backups/piazza-<stamp>.dump[.age] [backups/piazza-<stamp>.files.tar.gz[.age]]
#
# it replaces what the database holds now with what the dump holds, and asks
# before it does. A backup nobody has restored is a hope: try this once on
# another machine before the day it matters.
#
# A sealed backup (.age) is opened first, with the key `piazza backup-key`
# made (-i) or the passphrase file it was sealed with (-p), by the app's own
# binary: nothing is stopped or replaced until both files have opened whole.
# What they hold is written, for the minutes of the restore, to a folder of
# ./backups only this account reads, and removed after. The age command
# opens them too, anywhere: age -d -i key.txt file.age > file
#
# the dump holds some things sealed - authenticator secrets, what outgoing
# webhooks sign with, the keys of web push - and the files are sealed where
# they are kept: they open only with the DATA_KEY (or, where none was set,
# the SESSION_SECRET) of the .env the backup was taken under. Restore that
# .env with it, or those are lost.
set -eu

IDENTITY=""
PASSFILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    -i) IDENTITY="${2:-}"; shift 2 ;;
    -p) PASSFILE="${2:-}"; shift 2 ;;
    *) break ;;
  esac
done
DUMP="${1:-}"
FILES="${2:-}"
[ -f "$DUMP" ] || { echo "usage: sh restore.sh [-i key.txt | -p passphrase.txt] <dump> [files.tar.gz]" >&2; exit 1; }
[ -z "$FILES" ] || [ -f "$FILES" ] || { echo "restore: $FILES is not a file" >&2; exit 1; }

umask 077
WORK="$(mktemp -d backups/.restore-XXXXXX)"
trap 'rm -rf "$WORK"' EXIT

# unseal reads a sealed file into the work folder and says where; a plain one
# is used where it is
unseal() {
  case "$1" in
    *.age) ;;
    *) echo "$1"; return 0 ;;
  esac
  out="$WORK/$(basename "$1" .age)"
  if [ -n "$IDENTITY" ]; then
    [ -f "$IDENTITY" ] || { echo "restore: $IDENTITY is not a file" >&2; return 1; }
    key="$(cd "$(dirname "$IDENTITY")" && pwd)/$(basename "$IDENTITY")"
    docker compose run --rm -T --no-deps -v "$key:/run/piazza-backup-key:ro" app ./dist/api backup-open -i /run/piazza-backup-key < "$1" > "$out"
  elif [ -n "$PASSFILE" ]; then
    [ -f "$PASSFILE" ] || { echo "restore: $PASSFILE is not a file" >&2; return 1; }
    key="$(cd "$(dirname "$PASSFILE")" && pwd)/$(basename "$PASSFILE")"
    docker compose run --rm -T --no-deps -v "$key:/run/piazza-backup-pass:ro" app ./dist/api backup-open -p /run/piazza-backup-pass < "$1" > "$out"
  else
    echo "restore: $1 is sealed: say what opens it, -i key.txt or -p passphrase.txt" >&2
    return 1
  fi
  echo "$out"
}

PLAIN_DUMP="$(unseal "$DUMP")"
PLAIN_FILES=""
[ -z "$FILES" ] || PLAIN_FILES="$(unseal "$FILES")"

printf 'This replaces the database of this piazza with %s. Type "restore" to go on: ' "$DUMP"
read -r answer
[ "$answer" = "restore" ] || { echo "nothing was changed"; exit 1; }

docker compose stop app
docker compose exec -T db pg_restore -U piazza -d piazza --clean --if-exists --no-owner < "$PLAIN_DUMP"

if [ -n "$PLAIN_FILES" ]; then
  docker compose run --rm -T --no-deps --entrypoint tar app -xzf - -C /data < "$PLAIN_FILES"
fi

docker compose start app
echo "restored. The app runs any migration newer than the backup as it starts."
echo "What the dump holds sealed, and the files, open only with the DATA_KEY (or SESSION_SECRET) of the .env it was taken under."
