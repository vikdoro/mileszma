# Mi lesz ma?

A personal meal planner. Pick a range of days, put saved dishes into each day's meals, and the app works out what to buy and fills your [Kifli](https://www.kifli.hu) cart (with the Kifli integration turned on).

The UI is Hungarian only. The app is single-user and runs on localhost; the only login is Kifli's OAuth.

## Stack

- `backend/`: FastAPI, managed with [uv](https://docs.astral.sh/uv/). It talks to Kifli through its MCP server.
- Storage: the app stores its data in Postgres, run in development by a local [Supabase](https://supabase.com/docs/guides/local-development).
- `frontend/`: Vite, React, TypeScript and Tailwind. The browser never talks to Kifli directly.
- `prototypes/meal-plan/`: a static HTML prototype of the planner, kept as the UI reference.

## Running locally

Requirements: Node 22, uv (Python 3.12 or newer), Docker (OrbStack or Docker Desktop) and the Supabase CLI 3.5 or newer (`brew install supabase/tap/supabase`).

```sh
# database, from the repo root (see Database below)
supabase start

# backend, on :8000
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000

# frontend, on :5173 (proxies /api to :8000)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The app starts with Kifli off. To turn it on, run the backend like this instead:

```sh
cd backend
KIFLI_ENABLED=1 uv run uvicorn app.main:app --reload --port 8000
```

With Kifli on, connect your account from the app to order; tokens are stored in `backend/data/kifli_auth.json`.

Environment variables (all optional):

| Variable | Default | Purpose |
|---|---|---|
| `KIFLI_ENABLED` | off (unset); on with `1` or `true`, any case | Turns the Kifli integration on: product links, shopping and the cart |
| `DATABASE_URL` | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` | Postgres database the app reads and writes; must be migrated |
| `FRONTEND_URL` | `http://localhost:5173` | Where the Kifli OAuth callback redirects |
| `KIFLI_API_PROXY` | `http://localhost:8000` | Backend the Vite dev server proxies `/api` to |

`backend/data/` is gitignored.

### Database

A local Postgres run by the Supabase CLI, used as plain Postgres. The app keeps all its data in it. From the repo root:

```sh
supabase start          # start it; a new database gets all migrations
supabase migration up   # apply new migrations after pulling
supabase db reset       # rebuild it from the migrations (deletes the app's data)
supabase stop           # stop it
```

Connection URL: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`. The migrations in `supabase/migrations/` are the only way the schema changes. Every table has row level security on and no policies, so Supabase's own API can read nothing.

The data belongs to households; until sign-in exists the app uses the fixed household 1, which holds everything from before households.

With OrbStack, `docker.expose_ports_to_lan` is on by default, so while Supabase runs, Docker publishes the database on `0.0.0.0:54322` with the password `postgres`, reachable from the local network. Before importing real data, turn it off with `orb config set docker.expose_ports_to_lan false`, then restart Supabase. The connection URL stays as above (`127.0.0.1`).

#### Importing old data

The app no longer reads `backend/data/app.db`, the file from when it stored its data in SQLite. A one-off command copies such a file into one household: its dishes, plan, plan history, meals and team. With Supabase running, from `backend/`:

```sh
uv run python -m tools.import_sqlite data/app.db --household 1
```

The household given with `--household` must exist and have no dishes or plan yet; the file's meals and team replace the ones it has. It either imports everything or nothing, and never changes the SQLite file. Dishes get new ids. It writes to the local database unless `DATABASE_URL` names another one. Stop the app while it runs.

## Tests

```sh
supabase start   # from the repo root
cd backend && uv run pytest
cd frontend && npx vitest run && npm run build
```

The backend tests need the local database running. They create and drop their own `kifli_test_*` databases on it. `TEST_DATABASE_URL` (default: the URL above) and `SUPABASE_BIN` (default: `supabase` on `PATH`) override where they connect and which CLI they run.

CI (`.github/workflows/ci.yml`) runs both on every push to `main` and every pull request, starting Supabase itself, plus gitleaks and semgrep.

## Docs

- [`docs/plan.md`](docs/plan.md): the project plan and its milestones
- [`docs/milestones/`](docs/milestones): the specs for each feature, by milestone
- [`docs/recipe-cart-app.md`](docs/recipe-cart-app.md): reference for the backend (units, pack maths, the Kifli gateway, the API)
- [`docs/hungarian-ui.md`](docs/hungarian-ui.md): UI language and formatting rules
- [`docs/backlog.md`](docs/backlog.md): ideas for later
