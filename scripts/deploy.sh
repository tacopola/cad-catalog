#!/bin/sh
# Deploys the app, or rolls back to an older version.
#   ./scripts/deploy.sh          latest version on main
#   ./scripts/deploy.sh <sha>    a specific version (an older sha rolls back)
# Steps: update the code, pull the images CI built, back up, restart. Migrations and
# the storage bucket setup run before the api starts (compose dependencies).
# Only commits that passed CI have images, so a failed commit can't be deployed.
# Needs `docker login ghcr.io` once. BACKUP_DIR changes where backups go.

main() {
  set -eu
  cd "$(dirname "$0")/.."

  # Don't deploy if someone edited files on the server (.env files are fine)
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "!!  This checkout has uncommitted changes to tracked files — refusing to deploy."
    echo "    Commit them to the repo (or undo them with: git checkout -- .) and run again."
    git status --short
    exit 1
  fi

  echo "==> Updating checkout"
  git fetch origin main
  git reset --hard origin/main
  # Images are tagged with the full sha, short ones work too
  TAG="$(git rev-parse --verify "${1:-origin/main}^{commit}")"

  echo "==> Pulling the images CI built for $TAG"
  if ! IMAGE_TAG="$TAG" docker compose pull backend frontend; then
    echo "!!  No images for $TAG. CI is still running or its checks failed:"
    echo "    see the repo's Actions tab. Nothing was changed on this server."
    exit 1
  fi

  if [ -n "$(docker compose ps --status running -q postgres 2>/dev/null)" ]; then
    ./scripts/backup.sh pre-deploy
  else
    echo "==> Database not running yet: first deploy, nothing to back up"
  fi

  echo "==> Deploying version: $TAG"
  touch .env
  if grep -q '^IMAGE_TAG=' .env; then
    sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$TAG/" .env
  else
    echo "IMAGE_TAG=$TAG" >> .env
  fi
  docker compose up -d

  echo "==> Waiting for the api to be healthy (up to 2 minutes)"
  HEALTH=""
  for _ in $(seq 24); do
    sleep 5
    HEALTH="$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q backend)" 2>/dev/null || true)"
    [ "$HEALTH" = "healthy" ] && break
  done
  docker compose ps
  if [ "$HEALTH" = "healthy" ]; then
    # Remove this app's older images to save disk
    docker images --format '{{.Repository}}:{{.Tag}}' | grep 'cad-catalog-' \
      | grep -v ":$TAG\$" | xargs -r docker rmi > /dev/null 2>&1 || true
    docker image prune -f > /dev/null
    echo "==> Done: $TAG is live"
  else
    echo "!!  The api isn't healthy ($HEALTH). Check: docker compose logs backend migrate storage-init"
    echo "    Roll back with: ./scripts/deploy.sh <previous-sha>   (backup is in ${BACKUP_DIR:-backups}/pre-deploy)"
    exit 1
  fi
}

# Wrapped in main() because git reset above can replace this file while it runs
main "$@"
