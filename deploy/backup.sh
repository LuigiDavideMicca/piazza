#!/bin/sh
# One backup of everything piazza holds, now: the database as a dump and the
# files as a tarball, side by side in ./backups. Run from the directory with
# docker-compose.yml.
#
#   sh backup.sh                 writes backups/piazza-<stamp>.dump and .files.tar.gz
#   sh backup.sh remote:bucket   and copies both there with rclone, if installed
#
# the .env is not in either, on purpose: it holds the key to what the dump
# keeps sealed (DATA_KEY, or SESSION_SECRET where none is set). Keep a copy
# of it somewhere the backups are not - a restore needs both.
#
# a nightly cron line:
#   15 3 * * *  cd /srv/piazza && sh backup.sh remote:bucket >> backups/backup.log 2>&1
set -eu

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p backups

# each is written beside its name and moved onto it when it is whole: a dump
# cut short must not sit among the ones that are kept, looking like a backup
trap 'rm -f "backups/piazza-$STAMP.dump.part" "backups/piazza-$STAMP.files.tar.gz.part"' EXIT

docker compose exec -T db pg_dump -U piazza -d piazza --format=custom > "backups/piazza-$STAMP.dump.part"
mv "backups/piazza-$STAMP.dump.part" "backups/piazza-$STAMP.dump"

# with STORAGE=s3 the files are in the bucket, not in the volume: there is
# nothing here to put in a tarball, and the bucket is backed up the bucket's
# way - versioning, or a copy to another bucket (docs/self-hosting.md)
STORAGE="$(docker compose exec -T app printenv STORAGE 2>/dev/null | tr -d '\r' || true)"
if [ "$STORAGE" = "s3" ]; then
  echo "backup: STORAGE=s3, the files are in the bucket: no tarball of them is written. Back the bucket up as docs/self-hosting.md#files-in-a-bucket says"
  echo "backup: backups/piazza-$STAMP.dump"
else
  # the volume is read through the app's own container, which already mounts it
  docker compose exec -T app tar -czf - -C /data uploads > "backups/piazza-$STAMP.files.tar.gz.part"
  mv "backups/piazza-$STAMP.files.tar.gz.part" "backups/piazza-$STAMP.files.tar.gz"
  echo "backup: backups/piazza-$STAMP.dump and backups/piazza-$STAMP.files.tar.gz"
fi

if [ "${1:-}" != "" ]; then
  command -v rclone >/dev/null 2>&1 || { echo "backup: rclone is not installed, nothing copied to $1" >&2; exit 1; }
  rclone copy "backups/piazza-$STAMP.dump" "$1"
  [ -f "backups/piazza-$STAMP.files.tar.gz" ] && rclone copy "backups/piazza-$STAMP.files.tar.gz" "$1"
  echo "backup: copied to $1"
fi

# the last fourteen of each stay on this machine
KEEP="${BACKUP_KEEP:-14}"
ls -1t backups/piazza-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm --
ls -1t backups/piazza-*.files.tar.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm --
