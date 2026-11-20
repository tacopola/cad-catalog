#!/bin/sh
# Runs every test, integration ones included, against a throwaway Postgres and an
# S3-compatible store (RustFS; MinIO no longer publishes images):
#   npm run test:db                            everything
#   npm run test:db -- tests/workflow.test.ts  one file
# Both live in temporary containers removed at the end. Needs Docker running.
set -eu
cd "$(dirname "$0")/.."

if ! docker info > /dev/null 2>&1; then
  echo "Docker isn't running. Start Docker Desktop (WSL integration on) and try again."
  exit 1
fi

PG="catalog-test-pg-$$"
S3="catalog-test-s3-$$"
docker run -d --rm --name "$PG" -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=test -p 127.0.0.1::5432 postgres:17-alpine > /dev/null
docker run -d --rm --name "$S3" -e RUSTFS_ACCESS_KEY=testkey -e RUSTFS_SECRET_KEY=testsecret \
  -e RUSTFS_VOLUMES=/data -p 127.0.0.1::9000 rustfs/rustfs:1.0.6 > /dev/null
trap 'docker stop "$PG" "$S3" > /dev/null 2>&1' EXIT INT TERM

until docker exec "$PG" pg_isready -q -U test -h 127.0.0.1; do sleep 1; done
PG_PORT="$(docker port "$PG" 5432/tcp | head -1 | sed 's/.*://')"
S3_PORT="$(docker port "$S3" 9000/tcp | head -1 | sed 's/.*://')"
URL="postgres://test:test@127.0.0.1:$PG_PORT/test"
S3_ENDPOINT="http://127.0.0.1:$S3_PORT" S3_BUCKET=test-bucket S3_ACCESS_KEY_ID=testkey S3_SECRET_ACCESS_KEY=testsecret \
  APP_URL=http://app.test npx tsx scripts/storage-init.ts > /dev/null

echo "==> Migrating and seeding the test database"
DATABASE_URL="$URL" npx tsx scripts/migrate.ts > /dev/null
DATABASE_URL="$URL" APP_URL=http://app.test S3_BUCKET=x S3_REGION=x S3_ACCESS_KEY_ID=x S3_SECRET_ACCESS_KEY=x MAIL_FROM=x \
  npx tsx scripts/seed.ts > /dev/null

echo "==> Running the tests"
TEST_DATABASE_URL="$URL" S3_TEST_ENDPOINT="http://127.0.0.1:$S3_PORT" S3_TEST_BUCKET=test-bucket \
  S3_TEST_ACCESS_KEY_ID=testkey S3_TEST_SECRET_ACCESS_KEY=testsecret npx vitest run "$@"
