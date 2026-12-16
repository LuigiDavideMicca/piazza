#!/bin/sh
# One backup of everything piazza holds, now: the database as a dump and the
# files as a tarball, side by side in ./backups. Run from the directory with
# docker-compose.yml.
#
#   sh backup.sh                 writes backups/piazza-<stamp>.dump.age and .files.tar.gz.age
#   sh backup.sh remote:bucket   and copies both there with rclone, if installed
#
# Sealed before they are written: with BACKUP_RECIPIENTS (public keys, whose
# secret halves are kept away from this machine) or BACKUP_PASSPHRASE_FILE
# set in .env, the dump and the tarball go from pg_dump and tar through the
# app's own `backup-seal` into age files, and nothing plain is written on
# the way (docs/self-hosting.md#backups). Without either they are written
# plain, as before 0.8, and NOT copied anywhere: a plain backup does not
# leave this machine unless BACKUP_ALLOW_PLAIN=1 says the destination seals
# it itself (an rclone crypt remote).
#
# the .env is not in either, on purpose: it holds the key to what the dump
# keeps sealed and to the files (DATA_KEY, or SESSION_SECRET where none is
# set). Keep a copy of it somewhere the backups are not - a restore needs
# both, and the key that opens the backups as well.
#
# a nightly cron line:
#   15 3 * * *  cd /srv/piazza && sh backup.sh remote:bucket >> backups/backup.log 2>&1
set -eu

STAMP="$(date +%Y%m%d-%H%M%S)"
# what is written here is readable by this account alone
umask 077
mkdir -p backups

DUMP="backups/piazza-$STAMP.dump"
FILES="backups/piazza-$STAMP.files.tar.gz"
STATUS="backups/.piazza-$STAMP.status"

# each is written beside its name and moved onto it when it is whole: a dump
# cut short must not sit among the ones that are kept, looking like a backup
trap 'rm -f "$DUMP.part" "$DUMP.age.part" "$FILES.part" "$FILES.age.part" "$STATUS"' EXIT

# the app's binary seals, with what .env gives the app: 0 it can, 3 no way
# to seal is set, anything else a setting that is wrong
SEAL=1
docker compose exec -T app ./dist/api backup-seal --check || {
  code=$?
  if [ "$code" -ne 3 ]; then
    echo "backup: the backup cannot be sealed as .env says, and is not written" >&2
    exit 1
  fi
  SEAL=0
  echo "backup: WARNING: no BACKUP_RECIPIENTS or BACKUP_PASSPHRASE_FILE in .env: this backup is written plain (docs/self-hosting.md#backups)" >&2
}

# keep writes what a command prints into a file, sealed or plain, and fails
# when the command failed: a dump that stopped half way is not sealed into
# a file that looks whole. It says the name it wrote
keep() {
  out="$1"
  shift
  if [ "$SEAL" = 1 ]; then
    { if "$@"; then s=0; else s=$?; fi; echo "$s" > "$STATUS"; } | docker compose exec -T app ./dist/api backup-seal > "$out.age.part"
    [ "$(cat "$STATUS")" = 0 ] || { echo "backup: $* failed" >&2; return 1; }
    mv "$out.age.part" "$out.age"
    echo "$out.age"
  else
    "$@" > "$out.part"
    mv "$out.part" "$out"
    echo "$out"
  fi
}

written="$(keep "$DUMP" docker compose exec -T db pg_dump -U piazza -d piazza --format=custom)"

# with STORAGE=s3 the files are in the bucket, not in the volume: there is
# nothing here to put in a tarball, and the bucket is backed up the bucket's
# way - versioning, or a copy to another bucket (docs/self-hosting.md)
STORAGE="$(docker compose exec -T app printenv STORAGE 2>/dev/null | tr -d '\r' || true)"
if [ "$STORAGE" = "s3" ]; then
  echo "backup: STORAGE=s3, the files are in the bucket: no tarball of them is written. Back the bucket up as docs/self-hosting.md#files-in-a-bucket says"
else
  # the volume is read through the app's own container, which already mounts it
  written="$written $(keep "$FILES" docker compose exec -T app tar -czf - -C /data uploads)"
fi
echo "backup: $written"

if [ "${1:-}" != "" ]; then
  if [ "$SEAL" = 0 ] && [ "${BACKUP_ALLOW_PLAIN:-}" != "1" ]; then
    echo "backup: not copied to $1: the backup is plain. Set BACKUP_RECIPIENTS in .env (docs/self-hosting.md#backups), or BACKUP_ALLOW_PLAIN=1 where $1 seals what it is given itself" >&2
    exit 1
  fi
  command -v rclone >/dev/null 2>&1 || { echo "backup: rclone is not installed, nothing copied to $1" >&2; exit 1; }
  for f in $written; do
    rclone copy "$f" "$1"
  done
  echo "backup: copied to $1"
fi

# the last fourteen of each kind stay on this machine
KEEP="${BACKUP_KEEP:-14}"
for kind in dump dump.age files.tar.gz files.tar.gz.age; do
  ls -1t backups/piazza-*."$kind" 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm --
done
