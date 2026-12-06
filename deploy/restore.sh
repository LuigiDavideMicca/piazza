#!/bin/sh
# Put a backup back. Run from the directory with docker-compose.yml.
#
#   sh restore.sh backups/piazza-<stamp>.dump [backups/piazza-<stamp>.files.tar.gz]
#
# it replaces what the database holds now with what the dump holds, and asks
# before it does. A backup nobody has restored is a hope: try this once on
# another machine before the day it matters.
#
# the dump holds some things sealed - authenticator secrets, what outgoing
# webhooks sign with, the keys of web push - and they open only with the
# DATA_KEY (or, where none was set, the SESSION_SECRET) of the .env the
# backup was taken under. Restore that .env with it, or those are lost.
set -eu

DUMP="${1:-}"
FILES="${2:-}"
[ -f "$DUMP" ] || { echo "usage: sh restore.sh <dump> [files.tar.gz]" >&2; exit 1; }

printf 'This replaces the database of this piazza with %s. Type "restore" to go on: ' "$DUMP"
read -r answer
[ "$answer" = "restore" ] || { echo "nothing was changed"; exit 1; }

docker compose stop app
docker compose exec -T db pg_restore -U piazza -d piazza --clean --if-exists --no-owner < "$DUMP"

if [ -n "$FILES" ]; then
  docker compose run --rm -T --no-deps --entrypoint tar app -xzf - -C /data < "$FILES"
fi

docker compose start app
echo "restored. The app runs any migration newer than the backup as it starts."
echo "What the dump holds sealed opens only with the DATA_KEY (or SESSION_SECRET) of the .env it was taken under."
