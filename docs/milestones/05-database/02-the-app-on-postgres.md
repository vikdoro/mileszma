# The app on Postgres

Status: done

Milestone 5, feature 2. Feature list: `docs/milestones/05-database/README.md`. Plan: `docs/plan.md` (Milestone 5, Decisions). Feature 1, which this builds on: `docs/milestones/05-database/01-local-supabase-and-migrations.md`.

## Goal

The backend reads and writes all app data in the Postgres database named by `DATABASE_URL`, using the schema that feature 1's migrations create. SQLite goes: the `CREATE TABLE` script (`SCHEMA`), the column checks (`migrate()`), `sqlite3` and `KIFLI_APP_DB`. The API's requests and responses stay byte-for-byte the same, so nothing changes on screen. The whole backend suite runs on Postgres, each test isolated, locally and in CI.

## Non-goals

- Households, or any change to the schema or `supabase/migrations/` (feature 3). No new migration in this feature.
- Importing `backend/data/app.db` (feature 4). Don't read, move, open or delete that file. After this feature the app simply stops using it; the local database starts empty.
- Any change to `frontend/`, to API shapes, status codes or error codes, or to the Kifli gateway. Nothing connects to the real Kifli server; tests use `FakeGateway`.
- Async database access. Repos stay synchronous, as they are now. Async endpoints (shopping, cart) already call the repos synchronously; leave them that way.
- Supabase's own API, auth or client libraries. The backend connects to Postgres with psycopg as the `postgres` user, like the tests do.
- Hosting concerns (TLS settings, Supabase's transaction pooler, connection limits of a hosted plan). Milestone 7.
- Changing `.github/workflows/ci.yml`. CI already installs the CLI, runs `supabase start` and then the tests (feature 1).

## Behavior

### Configuration

- `DATABASE_URL` is a libpq connection URL. When it is unset, the app uses the local Supabase database, `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, so `uv run uvicorn app.main:app` keeps working after `supabase start` with no setup.
- `KIFLI_APP_DB` is no longer read. Setting it has no effect, and no SQLite file is created anywhere.
- `create_app(database_url, gateway, today=date.today)`. The first parameter is the URL; it used to be a file path. `_default_app()` passes `DATABASE_URL` or the default.
- Creating the app and importing `app.main` do no database I/O. With `DATABASE_URL` pointing at an unreachable server, `import app.main` succeeds and `GET /api/config` answers. Only endpoints that read or write data need the database. When it isn't reachable they fail with a 500, and the app keeps working once the database is back.
- The schema is never created or changed by the app. It expects a database already migrated with `supabase migration up`.

### Data

- Everything the API saved is still there after the app restarts. A new process reading the same database returns the same dishes, plan, meals and team.
- Default meals and team: the first time an app instance reads or saves meals (or team), it writes the defaults if that table is empty, as today, and never again. Two app instances starting on the same empty database still end up with five meals and one team member, not ten and two. If the request that triggered the write is then rejected (a 409 or 422 from saving meals or team), the defaults must still be there afterwards. So write them in their own transaction, not inside the request's transaction, and remember that this instance has done it only after that transaction commits.
- Each repository call is one transaction, as now: it commits when the call returns and rolls back when it raises. A rejected change (`InUseError`, `SettingsError`, a 404) leaves the database unchanged. No connection is left idle in a transaction after a request.
- API output stays identical to the SQLite version:
  - `updated_at` (dish and dish list) is `YYYY-MM-DDTHH:MM:SSZ`: UTC, whole seconds truncated (not rounded), whatever the connection's `TimeZone`. A stored `2026-12-01T10:00:00.750+02:00` is shown as `2026-12-01T08:00:00Z`. Saving stores the current time, in UTC, truncated to the second, as today.
  - Plan `date`s and the `dates` in `meal_in_use`, `cook_in_use` and `dish_in_use` errors are `YYYY-MM-DD` strings, sorted and unique as before.
  - Booleans (`not_cooking`, `leftover`, `ordered`) are JSON booleans. Amounts keep their float values (`0.5` stays `0.5`).
  - The dish list keeps its order (title, case-insensitive, in Python) and its `ingredient_count`.
- Stored values are native Postgres values (the schema's types already require most of this):
  - `steps_json`, `ingredients_json` and `entries_json` hold JSON arrays, and `kifli_product_json` a JSON object. None of them holds a JSON string with the JSON encoded inside it.
  - A missing product or a missing override is SQL `NULL`, not JSON `null`.
  - `date` columns hold dates and boolean columns hold booleans. `updated_at` is a `timestamptz` at the save time.

### Tests and isolation

- Every test that creates an app uses `pg_url` (shared database, emptied before each test) from `backend/tests/conftest.py`. Only a test that needs a second database at the same time uses `pg_fresh_url`. One test does now (`test_each_app_reads_and_writes_only_its_own_database`), plus feature 1's own tests.
- The `client` fixture is `TestClient(create_app(pg_url, gateway))`. The per-file `db` fixtures return `pg_url`. Tests that seed or inspect rows directly use `tests.postgres.query(url, sql, params)`, with `%s` placeholders.
- `pg_fresh_url` and the session database call `app.db.close_pool(url)` before they drop their database, so no pool keeps connections to a dropped database.
- The reset before each test reuses one open connection per database (`tests/postgres.py`). Opening a connection costs about 8 ms (password hashing), more than the TRUNCATE.
- Removed: the tests that only upgrade old SQLite files (see Test plan). Everything they checked that still exists is covered elsewhere.

## Design

### Why these choices

- **A connection pool** (`psycopg_pool.ConnectionPool`) rather than a connection per call. Opening a connection to the local database costs about 8 ms. The current code opens one per repository call, which comes to 5,390 in one run of the suite, or about 45 s on top of an 8 s suite. A hosted database would cost far more per call. Taking a connection from a pool costs about 0.4 ms. Measured on this machine against Supabase Postgres 17.
- **One pool per database URL per process**, kept in `app/db.py`, not one per app instance. Tests create hundreds of apps on the same URL, and pools that are never closed would leak connections until Postgres refuses more. A server process creates one app, so a module-level registry costs nothing there.
- **Lazy open**: the pool for a URL opens on the first query, not in `create_app`. Then importing `app.main` (which builds the module-level `app`), and every test module that imports it, needs no database and doesn't connect to the developer's database by accident.
- **Defaults written lazily, once per instance**: they used to be written in `_OrderedList.__init__`. That can't stay, because creating the app must do no I/O. Meals and team can never be saved empty (a 422), so "empty table" still means "never set up".
- **`DATABASE_URL` defaults to the local Supabase URL**, as `KIFLI_APP_DB` defaulted to a local file. Milestone 7 sets it on the host.
- **`psycopg[binary,pool]`** as a main dependency. `binary` ships libpq, so nothing needs installing on the machine, and `pool` installs `psycopg-pool`.

### Files

- `backend/pyproject.toml`, `backend/uv.lock`: from `backend/`, run `uv add "psycopg[binary,pool]>=3.2"` and `uv remove --dev psycopg`. psycopg must appear once, in `[project].dependencies`, with both extras. Commit the lock; CI runs `uv sync --locked`.
- `backend/app/db.py`:
  - Module docstring: Postgres storage, schema in `supabase/migrations/`.
  - Delete `SCHEMA`, `migrate()`, the `sqlite3` import, the `Path(...).mkdir` calls and the `executescript` calls in every repo's `__init__`. Repo constructors take `database_url: str` (the attribute name may stay `path` or become `url`) and do no I/O.
  - Pool registry:
    ```python
    def _pool(url: str) -> ConnectionPool      # get or create-and-open, under a threading.Lock
    def close_pool(url: str) -> None           # close and forget; no-op if none (used by tests)
    @contextmanager
    def connect(url: str) -> Iterator[psycopg.Connection]   # pool.connection(): commit on success, rollback on raise
    ```
    `ConnectionPool(url, min_size=1, max_size=10, open=False, kwargs={"row_factory": dict_row}, check=ConnectionPool.check_connection)`, then `.open()`. `check` replaces a dead connection, for example after `supabase stop` and `supabase start`, so it isn't handed out. Use `dict_row` so `row["col"]` keeps working.
  - SQL: `?` becomes `%s`. `0`/`1` flags become `false`/`true`/`NOT col`. `_COUNTING_SLOT` becomes `s.not_cooking OR EXISTS (...)`. `cur.lastrowid` becomes `INSERT ... RETURNING id`. `executemany` lives on a cursor in psycopg 3 (`with conn.cursor() as cur: cur.executemany(...)`). A literal `%` in a query with parameters must be written `%%`.
  - Values: pass `date` objects, not ISO strings. Rows come back as `date`, `bool`, `datetime` and parsed JSON. Write JSON with `psycopg.types.json.Jsonb(...)`: `Jsonb(data.steps)`, `Jsonb(ing.kifli_product.model_dump(mode="json"))`, `Jsonb(_INGREDIENTS.dump_python(ingredients, mode="json"))`, and `Jsonb(entries)` for history. Pass `None` (not `Jsonb(None)`) for SQL NULL. Read JSON with `model_validate` / `validate_python`, not the `_json` variants. Format `updated_at` with `.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")`, and dates for `InUseError` with `.isoformat()`.
  - `RecipeRepo.list()`: `GROUP BY r.id` is valid in Postgres (`id` is the primary key). Format `updated_at` before building `RecipeSummary`.
  - `_OrderedList`: build table names with `psycopg.sql.Identifier` and keep the `TABLES` allow-list, rather than f-strings with `# nosemgrep`. Move the defaults into a method called at the start of `list()` and `save()`. It runs once per instance in its own transaction (its own `connect()`), serialised between processes with `pg_advisory_xact_lock(hashtext(<table>))` or `INSERT ... ON CONFLICT DO NOTHING`. Set the "done" flag after that transaction commits.
  - `_remove_meals`, `_remove_cooks`, `_remove_dish_from_plan`, `mark_ordered`, `save_slot`, `list_range`: same logic with the changes above. `ORDER BY ... m.position IS NULL, m.position, ...` is valid Postgres. Keep it.
- `backend/app/main.py`: `create_app(database_url: str, ...)`; `_default_app()` reads `DATABASE_URL` with the default above; drop `KIFLI_APP_DB`. `DATA_DIR` stays (it holds `kifli_auth.json`).
- `README.md`:
  - Stack: the app stores its data in Postgres, on a local Supabase in development. Drop the SQLite sentence.
  - Running locally: `supabase start` (from the repo root) comes before starting the backend.
  - Environment variables: replace the `KIFLI_APP_DB` row with `DATABASE_URL` (default `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, "Postgres database the app reads and writes; must be migrated").
  - Database section: drop "The app doesn't read it yet". The app uses it. `supabase db reset` deletes the app's data. The old `backend/data/app.db` is no longer read, and a later feature imports it. No import instructions; that is feature 4.
- `docs/recipe-cart-app.md`: the "Recipes (stored in SQLite)" heading becomes "stored in Postgres". In the file tree, `db.py` becomes repos over Postgres via psycopg with a connection pool, and `main.py` becomes `create_app(database_url: str, gateway: ...)`. Rewrite the **Database** paragraph: Postgres reached through `DATABASE_URL` (default the local Supabase database), schema created and changed only by the migrations in `supabase/migrations/`, not by the app, and JSON columns as `jsonb`. Keep the existing reason for JSON columns. Don't list every table; point to the migration.
- Not touched: `frontend/`, `supabase/`, `.github/workflows/ci.yml`, `backend/data/`, `backend/app/kifli/`, `backend/app/models.py`, `backend/app/planner.py`, any test file.

### Pitfalls found while checking the tests against a candidate implementation

- Writing defaults inside the request's transaction and setting the "done" flag before it commits loses the defaults when the same request is rejected. `test_unknown_id_rejected` and `test_duplicate_id_rejected` in `test_settings_api.py` catch this.
- The existing `_OrderedList` and `RecipeRepo` annotate with `list[...]` after defining a method named `list`. That only imports on Python 3.14 (lazy annotations), which is what `backend/.venv` uses. Run everything through `uv run` in `backend/`. A fresh venv on 3.12 fails at import with `TypeError: 'function' object is not subscriptable`, which has nothing to do with this feature.
- Running the suite against today's code (before the change) makes the app treat the URL as a SQLite path, which leaves stray `backend/postgresql:/...` directories. Delete them; never commit them.

## Test plan

New: `backend/tests/test_postgres_storage.py` (18 tests):

- Configuration: `_default_app` uses `DATABASE_URL`, ignores `KIFLI_APP_DB` and creates no file. The default URL is the local Supabase one. Creating the app, and importing `app.main` in a separate process, with an unreachable URL works and serves `/api/config`. Two apps on two databases see only their own data.
- Restart: data written through the API (dish with ingredients, product and meals, team, plan with an override) reads back identically from a new Python process.
- Defaults: two apps on one empty database leave five meals and one team member.
- Native values: `jsonb_typeof` of every JSON column, SQL NULL for a missing product or override, history entries as a JSON array, dates and booleans in plan rows, `updated_at` close to `now()`, and `updated_at` shown in UTC whole seconds under a non-UTC connection time zone (`?options=-c TimeZone=America/New_York` on `pg_url`).
- Connections: no session is idle in a transaction after successful, 404, 409 and 422 requests. A rejected meal removal changes no rows.
- Removed: no `sqlite`, `KIFLI_APP_DB`, `CREATE TABLE` or `PRAGMA` in `backend/app/**/*.py`. `app.db` has no `SCHEMA` or `migrate`. psycopg with `binary` and `pool` is a main dependency and not a dev one. `README.md` and `docs/recipe-cart-app.md` mention `DATABASE_URL` and Postgres and not `KIFLI_APP_DB`.

Changed, existing behaviour now on Postgres (same assertions, only how the database is chosen or read):

- `conftest.py`: `client` uses `pg_url`. The session database and `pg_fresh_url` call `app.db.close_pool` before dropping.
- `postgres.py`: the reset reuses one connection per database (`close_reset_connection` at teardown). New `query()` helper.
- `test_dish_deletion_api.py`, `test_removals_api.py`, `test_plan_ordered_api.py`: raw SQL through `query()`. History dates read as `date::text`, `entries_json` arrives parsed, and the `plan_history` column check reads `information_schema.columns`.
- `test_plan_api.py`, `test_plan_overrides_api.py`, `test_dish_fields_api.py`, `test_settings_api.py`, `test_kifli_switch.py` (the startup tests now set `DATABASE_URL`), `test_shopping_api.py`, `test_shopping_overrides.py`, `test_shopping_range_api.py`, `test_shopping_range_cart_api.py`, `test_shopping_range_ordered_api.py`, `test_recipes_api.py`: `pg_url` instead of a SQLite file.
- `test_shopping_range_ordered_api.py::test_include_ordered_matches_plan_without_any_marker`: compares with the same plan after the markers are cleared, instead of a second database. Dropping a database costs seconds late in a run.
- `test_settings_api.py::test_database_with_dishes_but_no_settings_gets_defaults_and_keeps_dishes` replaces the SQLite version: a dish row inserted directly, with empty meals and team, gets the defaults and keeps the dish.

Removed (they only upgraded old SQLite files): `test_dish_fields_api.py::test_existing_database_migrates_recipes_to_dishes` (2 cases) and `::test_migration_runs_once_and_keeps_new_values`, `test_plan_ordered_api.py::test_old_entries_read_back_not_ordered` and `::test_old_database_accepts_and_keeps_the_flag`, `test_plan_overrides_api.py::test_old_entries_read_back_with_null_ingredients` and `::test_old_database_accepts_overrides`. Defaults for `side`, `ordered` and `not_cooking` stay covered by `test_migrations.py`.

Run before implementation (Supabase running): 182 failed, 308 passed, 6 errors. The failures are the app writing to a SQLite file named after the URL, missing `close_pool`, and the docs. A throwaway candidate that follows this design passed all 495 tests in about 25 s (`test_docs_*` excepted, as the docs weren't written). That is up from about 8 s on SQLite: about 8 ms of reset per test plus real round trips.

## Acceptance criteria

- [ ] With Supabase running (`supabase start` from the repo root), `cd backend && uv run pytest -q` passes all 495 tests, in under a minute locally.
- [ ] `cd backend && uv lock --check` passes, and `uv sync --locked` works.
- [ ] `grep -rniE "sqlite|KIFLI_APP_DB|create table|pragma" backend/app` prints nothing. `grep -n "KIFLI_APP_DB\|SQLite" README.md docs/recipe-cart-app.md` prints nothing except, at most, one README sentence saying the old `backend/data/app.db` is no longer read.
- [ ] Manual restart check, from the repo root, with Supabase running:
  1. `cd backend && uv run uvicorn app.main:app --port 8000` (no environment variables).
  2. `curl -s -X POST localhost:8000/api/recipes -H 'content-type: application/json' -d '{"title":"Próba","servings":2}'` returns 201 with an `id`.
  3. Stop uvicorn (Ctrl-C) and start it again.
  4. `curl -s localhost:8000/api/recipes` lists "Próba".
  5. Delete it with `curl -s -X DELETE localhost:8000/api/recipes/<id>` (204). The dev database then holds no dishes; the default meals and team are there once anything has read them (for example `curl -s localhost:8000/api/settings/team`), since they are written on first use.
- [ ] `backend/data/app.db` is unchanged: same `shasum` and modification time before and after the test run and the manual check.
- [ ] After the test run, `select datname from pg_database where datname like 'kifli_test%'` on the local database lists nothing, and `git status` shows no `backend/postgresql:` directory.
- [ ] `git diff --stat` touches only `backend/app/db.py`, `backend/app/main.py`, `backend/pyproject.toml`, `backend/uv.lock`, `README.md` and `docs/recipe-cart-app.md`, plus this spec, the milestone README and the test files already changed.
- [ ] `docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.100.0 semgrep scan --config p/default --error --metrics off` passes, as in CI.
- [ ] CI's `backend` job passes on the PR.
