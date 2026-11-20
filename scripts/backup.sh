#!/bin/sh
# Backs up the database and the stored files (the storage volume). Safe to run while
# the app is up.
#   ./scripts/backup.sh          -> backups/manual/
#   ./scripts/backup.sh daily    -> backups/daily/
#   (deploy.sh uses ./scripts/backup.sh pre-deploy -> backups/pre-deploy/)
# Keeps the newest 14 of each in each folder (KEEP changes it). BACKUP_DIR changes the folder.
#
# Daily at 2:30am Singapore time on a UTC server (crontab -e):
#   30 18 * * * cd /root/cad-catalog && ./scripts/backup.sh daily >> backups/cron.log 2>&1
#
# Restore (stop the app first: docker compose stop backend frontend):
#   gunzip -c backups/<label>/<file>-db.sql.gz \
#     | docker compose exec -T postgres sh -c 'psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
#   docker compose stop storage
#   docker run --rm -i -v <volume>:/data alpine sh -c 'rm -rf /data/* && tar xzf - -C /data' \
#     < backups/<label>/<file>-storage.tar.gz      (<volume>: docker volume ls | grep storage)
#   docker compose up -d

main() {
  set -eu
  cd "$(dirname "$0")/.."
  LABEL="${1:-manual}"
  DIR="${BACKUP_DIR:-backups}/$LABEL"
  KEEP="${KEEP:-14}"
  STAMP="$(date +%Y-%m-%d_%H%M%S)"
  mkdir -p "$DIR"

  # Write to .part first so a failed run doesn't look like a good backup.
  # --clean lets a restore replace the current data
  DB_FILE="$DIR/$LABEL-$STAMP-db.sql.gz"
  echo "==> Backing up the database → $DB_FILE"
  docker compose exec -T postgres sh -c 'set -o pipefail; pg_dump --clean --if-exists --no-owner --no-privileges -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip' \
    > "$DB_FILE.part"
  mv "$DB_FILE.part" "$DB_FILE"

  # The storage volume (the drawings)
  PROJECT="$(docker compose config --format json | sed -n 's/^ *"name": "\([^"]*\)".*/\1/p' | head -1)"
  VOLUME="$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" \
    --filter label=com.docker.compose.volume=storage)"
  if [ -n "$VOLUME" ]; then
    FILES="$DIR/$LABEL-$STAMP-storage.tar.gz"
    echo "==> Backing up the stored files → $FILES"
    docker run --rm -v "$VOLUME":/data:ro alpine tar czf - -C /data . > "$FILES.part"
    mv "$FILES.part" "$FILES"
  fi

  # Keep only the newest $KEEP of each
  for kind in db storage; do
    ls -1t "$DIR"/*-"$kind".*.gz 2> /dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f
  done

  echo "==> Done: $(du -ch "$DIR"/"$LABEL-$STAMP"-* | tail -1 | cut -f1) in $DIR"
}

main "$@"
