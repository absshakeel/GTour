# Global Tourism Platform (GTour)

Monorepo for the Global Tourism Platform: destination discovery, tourism services, bookings, and administration.

## Monorepo structure

- **`apps/web`** (`gtour-web`, Next.js) — public/tourist web app (`http://localhost:3000`)
- **`apps/admin`** (`gtour-admin`, Next.js) — separate admin console (`http://localhost:3001`)
- **`apps/api`** (`gtour-api`, Express + MongoDB) — REST API (`http://localhost:5051`)
- **`packages/ui`** (`@gtour/ui`) — shared UI components (Button, Field, Card, Feedback, AuthGuard, etc.)
- **`packages/utils`** (`@gtour/utils`) — shared utilities (API client, session/auth storage, `cn`, shared DTO/types/helpers)
- **`packages/shared-types`** (`@gtour/shared-types`) — shared domain/types
- **`packages/validation`** (`@gtour/validation`) — shared Zod schemas/validation

## Tech stack

- **Frontend:** Next.js 16, React 19, TypeScript, Tailwind CSS, TanStack Table
- **API:** Express 5, TypeScript, MongoDB/Mongoose, JWT auth, Swagger (OpenAPI)
- **Uploads:** Cloudflare R2 (S3-compatible) for image storage/retrieval (via API upload endpoint)
- **Tooling:** pnpm workspaces, Turborepo, ESLint, Prettier, Jest, Playwright

## Prerequisites

- Node.js `>= 22`
- pnpm `>= 10.11.0` (repo uses `pnpm@10.11.0`)
- MongoDB (local or MongoDB Atlas)

## Local setup

1. **Enable pnpm / install dependencies**

   ```bash
   corepack enable
   corepack prepare pnpm@10.11.0 --activate
   pnpm install
   ```

2. **Configure environment variables** (see [Environment variables](#environment-variables))
   - Copy root template: `.env.example` → `.env` and fill API/server values
   - Create `apps/web/.env.local` and `apps/admin/.env.local` for frontend `NEXT_PUBLIC_*` values

3. **Start services**

   ```bash
   # all workspace dev tasks (parallel via turbo)
   pnpm dev

   # or run individually
   pnpm dev:api     # http://localhost:5051
   pnpm dev:web     # http://localhost:3000
   pnpm dev:admin   # http://localhost:3001
   ```

4. **Seed the demo dataset (Bangladesh)**

   ```bash
   pnpm --filter gtour-api seed:bangladesh
   ```

   Creates destinations, hotels, rooms, photographers, vehicles, bookings and
   payments, plus one account per role. Password for every demo account: `Demo1234!`

   | Role             | Account                                                        |
   | ---------------- | -------------------------------------------------------------- |
   | Admin            | `admin@demo.gtour.bd`                                          |
   | Tourist          | `rafiul.islam@demo.gtour.bd`, `nusrat.jahan@demo.gtour.bd`     |
   | Hotel owner      | `sabbir.hossain@demo.gtour.bd`, `farhana.rahman@demo.gtour.bd` |
   | Photographer     | `arif.chowdhury@demo.gtour.bd`                                 |
   | Vehicle provider | `jasim.uddin@demo.gtour.bd`                                    |

5. **Open apps**
   - Web: `http://localhost:3000`
   - Admin: `http://localhost:3001` — sign in at `/login` with an admin account
   - API: `http://localhost:5051/api/v1`
   - Swagger UI: `http://localhost:5051/api-docs`

## Environment variables

### API/server — root `.env`

The API loads env from root/cwd `.env` candidates. Use [`.env.example`](.env.example) as a template.

```env
# Database / server
MONGODB_URI=mongodb://localhost:27017/gtour
JWT_SECRET=your-secret-key-change-in-production
PORT=5051
NODE_ENV=development

# Allowed frontend origins (CORS)
FRONTEND_URL=http://localhost:3000
ADMIN_URL=http://localhost:3001
# Optional: comma-separated additional origins
# CORS_ORIGINS=http://localhost:3000,http://localhost:3001

# Cloudflare R2 (image uploads)
R2_ACCOUNT_ID=your-cloudflare-account-id
R2_ACCESS_KEY_ID=your-r2-access-key-id
R2_SECRET_ACCESS_KEY=your-r2-secret-access-key
R2_BUCKET_NAME=your-r2-bucket-name
R2_PUBLIC_URL=https://your-public-r2-domain   # no trailing slash
R2_UPLOAD_PREFIX=uploads                        # optional

# AI tourism assistant (Module 4) - optional. Blank disables the assistant.
GEMINI_API_KEY=
# GEMINI_MODEL=gemini-3.5-flash
# AI_MAX_HISTORY_MESSAGES=12
# AI_MAX_OUTPUT_TOKENS=1024
# AI_TIMEOUT_MS=30000
# AI_MAX_TOOL_ROWS=5
# AI_MAX_TOOL_STEPS=5
```

> **Restart `gtour-api`** after changing `.env`. Never commit secrets.

### Web app — `apps/web/.env.local`

```env
NEXT_PUBLIC_API_URL=http://localhost:5051/api/v1
NEXT_PUBLIC_ADMIN_URL=http://localhost:3001
```

### Admin app — `apps/admin/.env.local`

```env
NEXT_PUBLIC_API_URL=http://localhost:5051/api/v1
NEXT_PUBLIC_WEB_URL=http://localhost:3000
```

> `NEXT_PUBLIC_*` values are exposed to the browser and read at Next dev/build time — restart/rebuild the affected app after changes.

## Scripts (root)

```bash
pnpm dev            # run workspace dev tasks in parallel
pnpm dev:web        # web app only
pnpm dev:admin      # admin app only
pnpm dev:api        # API only

pnpm build          # build all
pnpm typecheck      # typecheck all
pnpm lint           # lint all
pnpm test           # tests
pnpm test:watch
pnpm test:coverage
pnpm test:e2e
pnpm format
pnpm format:check
pnpm clean
```

## Features / notes

- **Auth:** JWT-based auth/session handling; protected routes; admin access control.
- **Public app (`apps/web`):** destination discovery and detail pages (with the hotels,
  vehicles and photographers available at that destination), hotel/room discovery and
  booking, photographer and vehicle booking, and role dashboards for tourists, hotel
  owners, photographers and vehicle providers.
- **Admin console (`apps/admin`):** users management (view profile, suspend/activate),
  hotels moderation, read-only booking queue and payment ledger, destinations
  CRUD/archive, categories & locations CRUD, profile management, with
  filterable/paginated tables throughout.
- **Server-side business rules:** ownership, availability and price are always
  re-checked and recalculated on the server at booking time; a price snapshot is
  stored on the booking; double booking is prevented with an atomic availability
  check.
- **Image uploads:** `POST /api/v1/uploads/image` uploads to Cloudflare R2 and returns
  a public URL. All UI uploads use direct file selection — never an image-URL field.
  Legacy `/uploads` static serving remains for previously stored local files.
- **AI tourism assistant (optional, Module 4):** a floating assistant in `apps/web`
  answers travel questions about Bangladesh and can prepare a **booking draft** —
  it never books. Every tool is read-only, the price is quoted by the same server
  function the booking endpoint uses, and confirming happens in the normal booking
  form. Configure `GEMINI_API_KEY` to enable it; leave it blank and the assistant
  disables itself cleanly. See [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md).
- **Online payments (Module 5):** guests pay through SSLCommerz's hosted page — no
  card data reaches this app. When a guest may pay is a per-property
  `payment_policy` (`pay_on_request` / `pay_on_confirmation` / `pay_on_arrival`),
  snapshotted onto the booking. Refunds can be started by an admin or the owning
  provider and are capped at the captured amount; invoices render as PDFs and
  notifications go out over SMTP when `SMTP_HOST` is configured. Configure
  `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWD` to enable the gateway; leave
  them blank and the offline "record a payment" rail keeps working. See
  [docs/PAYMENTS.md](docs/PAYMENTS.md).
- **CORS:** API allows configured origins (`FRONTEND_URL`, `ADMIN_URL`, `CORS_ORIGINS`)
  so both web (`:3000`) and admin (`:3001`) can call the API in development.
- **Sessions (dev):** browser storage is per-origin, so web (`localhost:3000`) and
  admin (`localhost:3001`) have separate sessions; sign in to each as needed. Always
  use `localhost`, not `127.0.0.1` — the token is keyed by origin.

## Documentation

- [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) — scope, roles, exclusions
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — apps, packages, request flow
- [docs/ERD_MAPPING.md](docs/ERD_MAPPING.md) — entity mapping and its ambiguities
- [docs/TEAM_WORKFLOW.md](docs/TEAM_WORKFLOW.md) — task IDs and commit policy
- [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) — local setup, branching, quality gates
- [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md) — test layers, e2e constraints, CI
- [docs/RELEASE_STRATEGY.md](docs/RELEASE_STRATEGY.md) — versioning, deploy, rollback, risks
- [docs/ADMIN_PANEL.md](docs/ADMIN_PANEL.md) — console pages and conventions
- [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md) — Module 4 assistant: scope, config, streaming protocol
- [docs/PAYMENTS.md](docs/PAYMENTS.md) — Module 5 gateway: policies, statuses, refunds, invoices
- [docs/MODULE2_REPORT.md](docs/MODULE2_REPORT.md) — Module 2 deliverable report

> `docs/` is listed in `.gitignore` but deliberately force-added so documentation
> ships with the code: `git add -f docs/`.

## Troubleshooting

- **`Cannot find module '.../packages/shared-types/dist/index.js'`:** the shared workspace packages are compiled to `dist/` before the API starts. `pnpm dev` / `pnpm dev:api` build them automatically (Turbo's `dev` task depends on `^build`), so just re-run the dev command. If you invoke `ts-node-dev` directly, build them first with `pnpm --filter @gtour/shared-types build && pnpm --filter @gtour/validation build` (or use `pnpm --filter gtour-api dev`, which does it for you).
- **`Port 5000 is already in use`:** macOS AirPlay Receiver (ControlCenter) listens on port 5000. Either turn off _System Settings → General → AirDrop & Handoff → AirPlay Receiver_, or set a free port in root `.env` (e.g. `PORT=5051`) and point the frontends at it with `NEXT_PUBLIC_API_URL=http://localhost:5051/api/v1` in `apps/web/.env.local` and `apps/admin/.env.local`.
- **CORS error from admin (`localhost:3001`) to API:** ensure `ADMIN_URL=http://localhost:3001` (or include it in `CORS_ORIGINS`) in root `.env` and restart the API.
- **404 for an API/image URL:** verify `NEXT_PUBLIC_API_URL` points to the running API (`/api/v1`), the API is started, and (for images) `R2_PUBLIC_URL`/bucket public access is configured correctly.
- **`chext_driver.js` / “Permissions policy violation: unload…” in console:** typically emitted by a browser extension, not by this app; try an incognito window without extensions to confirm.
- **Assistant says it is unavailable / "temporarily unavailable":** check `GEMINI_API_KEY` is set in root `.env` **and restart the API**, then verify the model id still exists for your key (`GET /api/v1/chat/status` reports the active model). Model ids retire without notice — see [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md#3-configuration).
- **MongoDB connection issues:** verify `MONGODB_URI`, credentials/network access (Atlas IP allowlist), and that MongoDB is reachable; check API startup logs.

## API documentation

With the API running: **Swagger UI** at `http://localhost:5051/api-docs` (OpenAPI spec served by the API).
