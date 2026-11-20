# OTCBC Blueprint Catalog

Drawing control for a building contractor. One place that always shows the current issued
revision of every drawing on a project, keeps the full revision history, controls who can
approve and issue, and lets anyone holding a print check it is still current by scanning
its QR code.

- **`backend/`:** Node.js, Express 5, TypeScript, Drizzle ORM, PostgreSQL, Zod, pg-boss
  (jobs in Postgres), AWS SDK v3 (S3), pdf-lib + qrcode (stamps). A REST API under `/api`.
- **`frontend/`:** React 19, TypeScript, Vite, React Router, TanStack Query, Tailwind.
  A single-page app, served by nginx in production.
- **Storage:** a private S3 bucket. Files go from the browser straight to S3 with
  presigned URLs; the API never receives file bytes.

It was built from the Blueprint Catalog specification. Where it differs, see
[Differences from the specification](#differences-from-the-specification).

## Getting started

Needs Node.js 24 (22 or later) and Docker.

```bash
# Local Postgres and S3-compatible storage (RustFS)
docker compose -f docker-compose.dev.yml up -d

# API (terminal 1)
cd backend
cp .env.example .env
npm install
npm run storage:init        # bucket, versioning and CORS in the local storage
npm run db:migrate
npm run db:seed             # discipline and type codes, and the first admin
npm run dev                 # http://localhost:3000

# Frontend (terminal 2)
cd frontend
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :3000)
```

Open http://localhost:5173 and sign in as `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from
`backend/.env`. You must choose a new password first. Then invite people (Admin → Users:
they get an email with a link to choose their own password), create a project, add people,
add parties (consultants), and upload.

- Emails go through Resend (`MAIL_DRIVER=resend`, `RESEND_API_KEY` in `backend/.env`).
  With `MAIL_DRIVER=log` they are only written to the API log
- Storage console: http://localhost:9001 (rustfsadmin / rustfsadmin)

### Scripts

**backend** (`cd backend`):

| Script | |
|---|---|
| `npm run dev` / `npm start` | API and job worker, watch mode / production |
| `npm run typecheck` / `lint` / `test` | Checks. `test` runs unit tests; integration tests skip without a database |
| `npm run test:db` | Every test, against a throwaway Postgres and RustFS in Docker |
| `npm run db:generate` | New migration after editing `src/db/schema.ts`. Read the SQL before applying it |
| `npm run db:migrate` | Apply migrations (and create pg-boss's schema). Run before a new version starts |
| `npm run db:seed` | Lookups and the first admin. Safe to run again |
| `npm run storage:init` | Local storage only: bucket, versioning, CORS |
| `npm run stamp:samples` | Writes stamped sample PDFs to `backend/stamp-samples/` to check by eye and scan |

**frontend** (`cd frontend`): `npm run dev`, `build`, `typecheck`, `lint`, `test`.

### Tests

- **Unit** (always): workflow rules (`checkTransition`), numbering and filenames, file
  rules, stamp geometry including rotated pages and A1/A3 sizes, notification recipients,
  activity sentences, and in the frontend the bulk-upload file pairing and filename parsing.
- **Integration** (`backend/tests/`, need `TEST_DATABASE_URL`): sign-in, forced password
  change, deactivation, origin check, rate limit; project and member permissions; cross-project
  access returning 404; upload start rules and concurrent sequence numbers; `transitionRevision`
  including concurrent issues and a return racing an issue; viewer visibility; batch
  transitions; the public QR check.
- **Storage** (`tests/s3.test.ts`, also need `S3_TEST_*`): start, PUT, complete, issue,
  stamp, download; a checksum mismatch; a `.pdf` that isn't a PDF.

`npm run test:db` sets all of that up and tears it down. Never point `TEST_DATABASE_URL`
at a real database. CI (`.github/workflows/ci.yml`) runs everything plus `npm audit`.

## How it works

### Accounts

Admins invite people by email (Admin → Users → Invite user). The link works once, for 72
hours, and lets the person choose their own password; until then the account shows as
Invited and can be re-sent. A forgotten password: the admin sends a reset link (30 minutes),
which also signs the person out everywhere. Admins never see or set passwords. Only the first
admin, created by the seed, starts with a password and must change it at first sign-in.

### Roles

Per project: **viewer** < **uploader** < **approver** < **controller** (document
controller). A higher role can do everything a lower one can. Admins (a global flag) act as
controller on every project and also manage users, parties and projects, and withdraw
(void) revisions.

- Viewers only ever see issued and superseded revisions, everywhere (lists, counts, the
  activity log), and download the stamped PDF, never the original.
- Every request that names a drawing, revision or file resolves its project and checks
  membership in `middleware/project-access.middleware.ts`. Not a member: 404.
- Archived and completed projects are read-only, except an admin changing the status.

### Revision workflow

Draft → In review → Issued → Superseded, and Void (withdrawn, admin only) from any state.
Consultant drawings can be issued straight from draft by a controller. Every status change
goes through `modules/revisions/transitions.ts` (`transitionRevision`), which locks the drawing
and the revision, checks the rules (`checkTransition`, a pure function), and writes the
change, the current-revision pointer and the event in one transaction. A partial unique
index guarantees one issued revision per drawing.

### Requests, events and jobs

Each API request runs in one database transaction (`middleware/transaction.middleware.ts`);
an error response rolls everything back. Events and email outbox rows are written in that
transaction, and pg-boss jobs (stamping, PDF validation) are enqueued in it too, so a job
exists only if the change was saved. Jobs run in the API process: one stamp at a time, three
attempts, then the revision is flagged and controllers are emailed.

### Stamps and the QR check

At issue the original PDF is copied with a stamp on every page (corner chosen per project):
drawing number and revision, "ISSUED FOR CONSTRUCTION", the issue date and a QR code linking
to `/check/<token>`. When a revision is superseded or withdrawn its stamped copy is
regenerated with a red mark; until that is done viewers get "stamped PDF in preparation"
rather than a stale copy. The original is never modified.

The check page needs no sign-in, is rate limited, and returns only the drawing number,
revision, state (current, superseded, withdrawn), issue date and the latest revision.

### Emails

`MAIL_DRIVER`: `resend` (Resend HTTPS API, as in the dashboard app), `graph` (Microsoft 365 through Graph, sending as `MAIL_FROM`), `smtp`
(any SMTP server) or `log`. A job groups pending notifications per person, project and kind
each minute; issue emails wait `ISSUE_BATCH_MINUTES` so a batch of issues is one email.
Failures are retried three times. The acting user, muted members and deactivated users get
nothing; viewers only hear about revisions they can see.

## Production

`docker-compose.yml` runs Postgres, a one-off `migrate` service, the API (`backend`, with the
job worker) and `frontend` (nginx: the built app, `/api` proxied to the API, security
headers and the Content Security Policy). HTTPS is done by the reverse proxy in front
(Coolify's Traefik, Caddy, ...).

1. Copy `.env.example` to `.env` and `backend/.env.example` to `backend/.env`. Fill in real
   values: `POSTGRES_PASSWORD`, `STORAGE_ORIGIN`, `APP_URL` (the public https URL), the S3
   bucket and keys (leave `S3_ENDPOINT` blank for AWS), `MAIL_DRIVER=graph` and the
   `GRAPH_*` values, and unset `COOKIE_SECURE`.
2. `docker compose build`
3. `docker compose run --rm migrate` — migrations run as their own step, never at boot.
   `docker compose up -d` also runs it before the API starts.
4. First install only: `docker compose run --rm backend npm run db:seed` with
   `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` set.
5. `docker compose up -d`. Health: `GET /healthz` (process) and `GET /readyz` (database) on
   the API.

The API image runs as the `node` user; nginx serves static files. Only environment variables
differ between environments.

On Coolify: create a Docker Compose resource from this repository, set the variables above
in Coolify's environment, point the domain at the `frontend` service on port 80, and set
`REAL_IP_FROM` to the proxy's network range (e.g. `10.0.0.0/8`).

### S3 bucket

Create a private bucket in the company's region with **Block all public access** on and
**versioning enabled** (earlier stamped copies are kept as versions).

Bucket policy (HTTPS only):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyInsecureTransport",
      "Effect": "Deny",
      "Principal": "*",
      "Action": "s3:*",
      "Resource": ["arn:aws:s3:::BUCKET", "arn:aws:s3:::BUCKET/*"],
      "Condition": { "Bool": { "aws:SecureTransport": "false" } }
    }
  ]
}
```

IAM policy for the app's access key (read and write objects, nothing else: no delete, no
list, no bucket configuration):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject"],
      "Resource": "arn:aws:s3:::BUCKET/*"
    }
  ]
}
```

CORS (browser uploads from the app only):

```json
[
  {
    "AllowedOrigins": ["https://drawings.example.com"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type", "x-amz-checksum-sha256"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

`STORAGE_ORIGIN` in `.env` is the bucket's origin, e.g.
`https://BUCKET.s3.ap-southeast-1.amazonaws.com`.

The app never deletes objects, so storage only grows: abandoned uploads, discarded drafts
and every regenerated stamp stay in the bucket (as current or noncurrent versions). If that
matters, add a lifecycle rule such as "expire noncurrent versions after 365 days"; the
database never points at a noncurrent version.

Check once against the real bucket before go-live (the local storage is not S3): upload a
drawing, confirm the browser's PUT succeeds with the `x-amz-checksum-sha256` header, and that
a PUT of different bytes to a fresh upload URL is refused by S3.

### Backups and restore

Back up the database daily, e.g. `docker compose exec -T postgres pg_dump -U catalog -Fc catalog > catalog-$(date +%F).dump`,
and keep copies off the server. Files are in S3 with versioning; enable S3's own backup or
replication if needed.

Restore:

```bash
docker compose stop backend frontend
docker compose exec -T postgres dropdb -U catalog catalog
docker compose exec -T postgres createdb -U catalog catalog
docker compose exec -T postgres pg_restore -U catalog -d catalog < catalog-YYYY-MM-DD.dump
docker compose up -d
```

## Differences from the specification

Deliberate, and why:

- **Layout:** two npm packages (`backend/`, `frontend/`), no pnpm workspace or shared
  package, following the company's dashboard project. The few values the frontend shares
  (roles, statuses, limits) are mirrored in `frontend/src/lib/domain.ts`.
- **Sessions:** a `sessions` table with hashed random tokens (as in the dashboard project)
  instead of express-session + connect-pg-simple, so "sign out everywhere" is one delete
  by user. Same cookie flags (httpOnly, sameSite=lax, secure in production) and an 8-hour
  rolling idle timeout.
- **Deployment:** an API image and an nginx image (as in the dashboard project) instead of
  one image with Express serving the frontend. nginx sets the security headers and CSP
  (helmet is not used).
- **Local storage:** RustFS instead of MinIO, which no longer publishes images or binaries.
- **Schema:** the `session` table is replaced as above, and `events` has a `drawing_id`
  column so drawing-level events and the activity log survive a discarded draft.
- **Transitions (fixes):** `transitionRevision` locks the revision row as well as the
  drawing (locking only the drawing let a racing return move an issued revision back to
  draft); every event's `meta` has `drawingNo` and `revCode`; a superseded or withdrawn
  revision's stamp goes back to pending until its marked copy is ready.
- **Request handling:** the JSON content-type rule applies only to requests with a body;
  any error response rolls the request's transaction back.
- **Login rate limit:** 5 attempts a minute per email (as specified) but 30 per IP, since a
  site office's staff share one public address.
- **Check page:** a superseded revision whose drawing has nothing current (the newer one
  was withdrawn) returns `latestRevCode: null`, and the page says so.
- **Notifications:** withdrawing a revision that had been issued emails viewers too, since
  they may hold prints of it. Rows are written in the same transaction as the event
  (not after commit), which is safe because they are only rows.
- **Frontend:** plain React state and tables instead of React Hook Form and TanStack Table,
  native `<dialog>` and `<select>` instead of extra component libraries, and system fonts.
- **Added endpoint:** `GET /api/projects/:id/user-search` so controllers can find people to
  add as members (`/api/users` is admin-only).
- **Not built (out of MVP scope, as listed in the spec):** transmittals and submissions
  screens (tables exist), share links, dashboards, ZIP set downloads, SSO, markups.
