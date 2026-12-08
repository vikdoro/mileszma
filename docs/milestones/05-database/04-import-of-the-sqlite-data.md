# Import of the SQLite data

Status: done

Milestone 5, feature 4. Feature list: `docs/milestones/05-database/README.md`. Plan: `docs/plan.md` (milestones 5 to 7). Builds on features 1 to 3 (`01-local-supabase-and-migrations.md`, `02-the-app-on-postgres.md`, `03-households.md`).

## Goal

A one-off command copies an `app.db` file from the SQLite days into Postgres as one household: its dishes (with ingredients and the meals they suit), plan slots and entries, plan history, meals and team. Afterwards the API shows that household the same dishes, plan, meals and team as the SQLite app did. The command reads the file read-only and writes nothing unless the whole import succeeds. The user runs it by hand on the real `backend/data/app.db` after this milestone, and milestone 7 reuses it to load the owner's data into the hosted database.

## Non-goals

- Importing the real `backend/data/app.db` anywhere. Don't open, copy, move or change it. The tests build their own SQLite files under `tmp_path`.
- Merging into a household that already has dishes or a plan, or updating a previous import. The command refuses instead.
- Creating a household. The target must already exist (household 1 is seeded by the migrations; `app.db.create_household` makes others).
- SQLite files older than the last SQLite schema. The file must have every table and column of the schema below (the real file does). A missing one is an error, not a default.
- Keeping dish ids. Dish ids are one identity across households, so imported dishes get new ids and every reference to them is rewritten.
- Kifli: product copies on ingredients are imported as stored. Nothing connects to Kifli.
- Any change to `frontend/`, to the API, to `supabase/migrations/`, or to `.github/workflows/ci.yml`. No new dependency (`sqlite3` is in the standard library).
- Changing OrbStack's `docker.expose_ports_to_lan` setting. The README only explains it.

## Behavior

### The SQLite file

The last SQLite schema (`git show e3f35f0:backend/app/db.py`, `SCHEMA` plus `migrate()`), as the importer reads it:

| Table | Columns read | Notes |
|---|---|---|
| `recipes` | `id, title, servings, steps_json, notes, updated_at, side` | `steps_json` is JSON text (list of strings); `updated_at` text `YYYY-MM-DDTHH:MM:SSZ` |
| `recipe_meals` | `recipe_id, position, meal_id` | |
| `ingredients` | `recipe_id, position, name, amount, unit, source, kifli_product_json` | `kifli_product_json` is JSON text or null |
| `meals` | `id, position, name` | |
| `team` | `id, position, name` | |
| `plan_slots` | `date, meal_id, not_cooking` | `date` text `YYYY-MM-DD`; booleans are 0/1 |
| `plan_entries` | `date, meal_id, position, leftover, recipe_id, servings, cook, ingredients_json, ordered` | `ingredients_json` is JSON text (list of ingredients) or null |
| `plan_history` | `date, meal_name, not_cooking, entries_json` | `entries_json` is JSON text; dish names, no ids |

- The file is opened read-only (`sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)`). Afterwards its bytes and modification time are unchanged and no file is created next to it (no journal, no `-wal`, no `-shm`). A path that doesn't exist is an error and creates nothing.
- A file that isn't a SQLite database, or lacks one of the tables or columns above, is an error naming what's missing. Extra tables and columns are ignored.
- Rows are read in order: dishes by `id`; a dish's meals and ingredients by `position`; meals and team by `position`; slots by `date, meal_id`; a slot's entries by `position`; history by `id`.

### Validation (before anything is written)

Everything is read and checked first. Any problem is an error and nothing is written.

- Each dish goes through `RecipeIn` (title, servings, steps, notes, ingredients, meals, side), each ingredient through `Ingredient` with its `kifli_product` through `KifliProduct`. `updated_at` must parse as a UTC timestamp.
- Each meal and team item through `SettingItem`. Meal ids and team ids are each unique (the SQLite primary keys guarantee it).
- Each slot's `date` parses as a date. Each entry through `PlanEntry` (with its rewritten dish id), its `ingredients_json` through `list[Ingredient]`.
- Each history row: `date` parses as a date, `entries_json` is valid JSON. It is stored as parsed, without a model.
- Orphans are errors: an ingredient or dish meal whose dish isn't in `recipes`, an entry whose slot isn't in `plan_slots`, an entry whose non-null `recipe_id` isn't in `recipes`.
- Not checked, as in the app: dish meals, slots and entries naming a meal id that isn't in `meals`, and cooks that aren't in `team`. They are copied as they are.

### Writing

All writes happen in one transaction on `DATABASE_URL`. If anything fails, including a database error halfway (for example a number too big for a Postgres `integer`), the transaction rolls back and the household is exactly as before.

1. Lock and check the household, in this order:
   - Take the same advisory locks the settings lists use (`app.db._lock(conn, f"meals {household}")` and `f"team {household}"`), so a running app writing default meals or team for this household waits.
   - `SELECT id FROM households WHERE id = %s FOR UPDATE`. No row: refuse (`household N does not exist`). The row lock makes a second import into the same household wait, then refuse.
   - The advisory locks come first: a meals or team save in the app takes its advisory lock and then inserts, which needs a key-share lock on the household row. Taking the row lock first would deadlock with it.
   - If the household has any row in `recipes`, `plan_slots` or `plan_history`: refuse (`household N already has dishes or a plan`). Existing meals and team don't block: a household gets the defaults written on first use.
2. Meals and team: if the file's `meals` table has rows, delete the household's meals and insert the file's in order (positions 0, 1, 2, ...). Same for `team`. An empty table in the file leaves the household's list as it is.
3. Dishes, in old id order: insert into `recipes` with `household_id`, `title`, `servings`, `steps_json`, `notes`, `side` and the file's `updated_at` (kept, not now). Let the identity give the id, never insert an explicit one, so creating a dish afterwards still works. Map old id to new id. Write the dish's meals and ingredients the way `RecipeRepo` does (its `_write_meals` and `_write_ingredients` may be reused), which renumbers positions from 0 in the file's order.
4. Plan: insert each slot (`household_id, date, meal_id, not_cooking`), then its entries with `position` 0, 1, 2, ... in the file's order, `recipe_id` rewritten through the map (null stays null), and `servings`, `cook`, `ordered`, `leftover` and the ingredient override stored as `PlanRepo.save_slot` stores them.
5. History: insert each row with `household_id`, `date`, `meal_name`, `not_cooking` and `entries_json`.

After a successful import, for that household:
- `GET /api/recipes` and `GET /api/recipes/{new id}` return the same dishes as the SQLite app did, field for field, apart from `id`: title, servings, steps, notes, ingredients (with Kifli product copies), meals, side, `updated_at`, ingredient count.
- `GET /api/plan` over the file's dates returns the same slots, with dish ids rewritten to the new ids.
- `GET /api/settings/meals` and `GET /api/settings/team` return the file's lists.
- `plan_history` holds the file's rows.
- `POST /api/recipes` creates a dish with a new, unused id.
- Other households are untouched.

### Python API (`backend/tools/import_sqlite.py`)

The module lives outside `app/`: `tests/test_postgres_storage.py::test_no_sqlite_left_in_the_app` requires that nothing under `backend/app/` mentions SQLite, and that stays true.

```python
class SqliteImportError(Exception):
    """The import refused or failed; nothing was written. str() is the reason, for people."""

@dataclass(frozen=True)
class ImportSummary:
    household: int
    dishes: int
    slots: int
    entries: int
    history: int
    meals: int   # rows taken from the file; 0 when its table was empty
    team: int

def import_sqlite(sqlite_path: str | os.PathLike, database_url: str, household: int) -> ImportSummary: ...

def main(argv: list[str] | None = None) -> int: ...

if __name__ == "__main__":
    sys.exit(main())
```

- `import_sqlite` raises `SqliteImportError` for every refusal and every problem with the file (missing, not SQLite, missing table or column, invalid value, orphan). A database error while writing may surface as `psycopg.Error` or be wrapped; either way nothing is left behind.
- It uses `app.db.connect(database_url)` for the transaction. It doesn't close the pool (tests share it).
- `backend/tools/__init__.py` exists (empty), so `tools` is a regular package.

### Command

From `backend/`:

```sh
uv run python -m tools.import_sqlite data/app.db --household 1
```

- Positional `sqlite_path`. `--household N` is required (an int); no default, so the target is always explicit, also against the hosted database in milestone 7.
- The database is `DATABASE_URL`, defaulting to the same local URL as the app. Move `DEFAULT_DATABASE_URL` from `app/main.py` to `app/db.py` and import it in `main.py` (so `app.main.DEFAULT_DATABASE_URL` still exists); the command imports it from `app.db` and doesn't import `app.main`. No `--database-url` option: a URL with a password doesn't belong in shell history.
- Success: exit 0 and one line on stdout, exactly:
  `imported into household 1: 3 dishes, 4 plan slots, 5 plan entries, 1 history rows, 5 meals, 2 team members`
  (plain numbers, no plural handling).
- `SqliteImportError` or `psycopg.Error`: exit 1, nothing on stdout, one line on stderr: `import failed: <reason>`. Never print the database URL.
- Bad arguments (missing path or `--household`, non-int household): argparse's usage error, exit 2.
- `main` closes the pool for its URL (`app.db.close_pool`) before returning.

### README

- Replace "The old `backend/data/app.db` is no longer read; a later feature imports it." with an **Importing old data** subsection under Database: what it does, the command above (run from `backend/` with Supabase running), that the target household must have no dishes or plan yet, that it never changes the SQLite file, and that `DATABASE_URL` picks another database.
- A note under Database: with OrbStack, `docker.expose_ports_to_lan` is on by default, so while Supabase runs Docker publishes the database on `0.0.0.0:54322` with the password `postgres`, reachable from the local network. Before importing real data, turn it off with `orb config set docker.expose_ports_to_lan false` (then restart Supabase). Keep the connection URL as it is (`127.0.0.1`).

## Design

Files:
- new `backend/tools/__init__.py` (empty) and `backend/tools/import_sqlite.py` (the stub the tests load is there now; replace it).
- `backend/app/db.py`: add `DEFAULT_DATABASE_URL` (moved). No SQLite anywhere in `app/`.
- `backend/app/main.py`: import `DEFAULT_DATABASE_URL` from `app.db` instead of defining it.
- `README.md` as above. `docs/recipe-cart-app.md`: no change needed.

Decisions:
- **Outside `app/`**: the app has no SQLite code and a test keeps it so; the import is a tool used twice, not part of the running app.
- **New dish ids, rewritten references**: ids come from one identity across households; explicit ids could collide with another household's dishes and would leave the identity behind, so the next `POST /api/recipes` would fail.
- **Validate everything first, then write in one transaction**: a half-imported household would be refused by the next attempt, so a failure must leave nothing. The transaction is the guarantee; up-front validation gives clear messages.
- **Refuse on dishes, slots or history; not on meals or team**: the app writes default meals and team on first use (even a `GET`), so those are not a sign of earlier data. They are replaced by the file's.
- **`--household` required, no `--database-url`**: milestone 7 runs this against the hosted database, where a default household or a URL in argv are the wrong defaults.
- **Locks**: the household row lock serialises imports; the advisory locks are the ones `_OrderedList` takes, so a running app (for example the user's dev server on port 8000) can't write defaults for the same household in the middle. They are taken before the row lock, in the same order as the app (advisory lock, then the household row), so the import can't deadlock with a meals or team write. A plan save for this household during the import can still deadlock with it (the app inserts the slot, then waits on the household row; the import then waits on that slot's key); Postgres aborts one side, which rolls back completely. Stopping the app during the import is therefore still the advice, not a requirement.
- **SQL**: every statement is a literal with `%s` / `?` parameters, no string formatting of SQL (semgrep).

## Test plan

`backend/tests/test_import_sqlite.py` (new; uses `pg_url`, the shared migrated database emptied before each test). A helper builds SQLite files in `tmp_path` with the last SQLite schema (copied into the test as `OLD_SCHEMA`) and synthetic rows.

- Round trip: a file with 3 dishes (Kifli and home ingredients, meals, sides, steps, notes, `updated_at`), custom meals and a 2-person team, slots with a plain placement, a servings and cook override, an ingredient override, an ordered placement, a leftover with and without a dish, a not-cooking slot, and 1 history row. After import into household 1: the API's dishes, plan, meals and team match the file (ids rewritten), the history row is in the database, the summary counts match, and a new dish gets a fresh id.
- New ids: the file's dish ids are 5, 9, 12; the imported ones come from the identity, and entries point at them.
- Another household already has dishes (and a plan): import into household 1 still works, the ids don't clash, and household 2's dishes and plan are unchanged. Import into a second household works too.
- Default meals and team already written for the household (after a `GET`): the import still runs and replaces them. An empty `meals` / `team` table in the file leaves the household's lists as they are.
- The SQLite file is unchanged: SHA-256, `st_mtime_ns` and the directory listing.
- Refusals, each changing nothing (custom meals stay, counts unchanged): the household has a dish; only a plan slot; only a history row; the household doesn't exist.
- Failures leave nothing: an orphan entry (unknown dish), invalid JSON in an ingredient override, a database error halfway (an entry's `servings` too big for `integer`). After each the household has no dishes, slots, entries or history, its meals are still the defaults, and a valid import afterwards succeeds.
- File problems: missing path (and nothing created there), a text file, a file without `plan_history`, a file whose `plan_entries` lacks `ordered`.
- Command: `main()` success line on stdout and exit 0 with `DATABASE_URL` set; refusal exits 1 with `import failed: ...` on stderr, nothing on stdout, and no database URL in either; missing `--household` exits 2. `python -m tools.import_sqlite` in a subprocess from `backend/` imports a file (exit 0).
- `app.db.DEFAULT_DATABASE_URL` equals `app.main.DEFAULT_DATABASE_URL` and the local URL.
- README: mentions `python -m tools.import_sqlite`, `--household` and `expose_ports_to_lan`, and no longer says a later feature imports the file.

## Acceptance criteria

- [ ] With Supabase running (`supabase start` from the repo root), `cd backend && uv run pytest -q` passes all tests (with `SUPABASE_BIN=/opt/homebrew/bin/supabase` if `supabase` isn't on `PATH`), including `tests/test_import_sqlite.py` unchanged.
- [ ] `grep -rni sqlite backend/app` prints nothing.
- [ ] Manual check with a synthetic file, never the real one. From `backend/`, with Supabase running:
  1. `uv run python -c "import tests.test_import_sqlite as t, pathlib; t.write_sample(pathlib.Path('/tmp/kifli-sample.db'))"` (the test module's sample builder; run from `backend/`).
  2. `uv run python -c "from app.db import create_household, close_pool, DEFAULT_DATABASE_URL as u; print(create_household(u)); close_pool(u)"` prints a new household id `H` in the dev database.
  3. `uv run python -m tools.import_sqlite /tmp/kifli-sample.db --household H` prints `imported into household H: 3 dishes, ...` and exits 0. Running it again exits 1 with `import failed: household H already has dishes or a plan`.
  4. Clean up: `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -c 'delete from households where id = H'` (cascades) and `rm /tmp/kifli-sample.db`. Household 1 of the dev database is never touched. Leave the dev server on port 8000 alone.
- [ ] `backend/data/app.db` is unchanged: same `shasum` and modification time before and after the work.
- [ ] After the test run, `select datname from pg_database where datname like 'kifli_test%'` on the local database lists nothing.
- [ ] `git status` shows changes only in `backend/app/db.py`, `backend/app/main.py`, `backend/tools/`, `README.md`, plus this spec, the milestone README and `backend/tests/test_import_sqlite.py` already written.
- [ ] Semgrep as in CI, with the new files named since they aren't tracked yet: `docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.100.0 semgrep scan --config p/default --error --metrics off` and `docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.100.0 semgrep scan --config p/default --error --metrics off --no-git-ignore backend/tools/import_sqlite.py backend/tools/__init__.py backend/tests/test_import_sqlite.py`, from the repo root, both pass. Add `# nosemgrep` only on a line that builds no SQL from input, with the reason.
- [ ] CI's `backend` job passes on the PR.
