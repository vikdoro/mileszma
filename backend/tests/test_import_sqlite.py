"""Import of an app.db file from the SQLite days into one household.

Spec: docs/milestones/05-database/04-import-of-the-sqlite-data.md

Every SQLite file here is synthetic, written to tmp_path with the last SQLite schema. Never point
these tests at backend/data/app.db.
"""

import hashlib
import json
import os
import sqlite3
import subprocess
import sys
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.db import create_household
from app.main import create_app
from app.models import Ingredient
from tests.fakes import EGGS, FLOUR, YOGHURT, FakeGateway
from tests.postgres import FIXED_HOUSEHOLD_ID as FIXED
from tests.postgres import query
from tools.import_sqlite import ImportSummary, SqliteImportError, import_sqlite, main

BACKEND = Path(__file__).resolve().parents[1]
LOCAL_SUPABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
TODAY = date(2026, 12, 10)
HEADER = "x-test-household"

DEFAULT_MEALS = [
    {"id": "reggeli", "name": "Reggeli"},
    {"id": "tizorai", "name": "Tízórai"},
    {"id": "ebed", "name": "Ebéd"},
    {"id": "uzsonna", "name": "Uzsonna"},
    {"id": "vacsora", "name": "Vacsora"},
]
DEFAULT_TEAM = [{"id": "me", "name": "Én"}]

# The last SQLite schema: SCHEMA plus migrate() in `git show e3f35f0:backend/app/db.py`.
OLD_SCHEMA = """
CREATE TABLE recipes (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    servings INTEGER NOT NULL,
    steps_json TEXT NOT NULL,
    notes TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    side TEXT NOT NULL DEFAULT 'none'
);
CREATE TABLE recipe_meals (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    meal_id TEXT NOT NULL,
    PRIMARY KEY (recipe_id, meal_id)
);
CREATE TABLE ingredients (
    id INTEGER PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    amount REAL,
    unit TEXT,
    source TEXT NOT NULL,
    kifli_product_json TEXT
);
CREATE INDEX ingredients_recipe ON ingredients(recipe_id, position);
CREATE TABLE meals (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    name TEXT NOT NULL
);
CREATE TABLE team (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    name TEXT NOT NULL
);
CREATE TABLE plan_slots (
    date TEXT NOT NULL,
    meal_id TEXT NOT NULL,
    not_cooking INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (date, meal_id)
);
CREATE TABLE plan_entries (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    meal_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    leftover INTEGER NOT NULL,
    recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
    servings INTEGER,
    cook TEXT,
    ingredients_json TEXT,
    ordered INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (date, meal_id) REFERENCES plan_slots(date, meal_id) ON DELETE CASCADE
);
CREATE INDEX plan_entries_slot ON plan_entries(date, meal_id, position);
CREATE TABLE plan_history (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    meal_name TEXT NOT NULL,
    not_cooking INTEGER NOT NULL,
    entries_json TEXT NOT NULL
);
"""


# --- Synthetic SQLite files -----------------------------------------------------------------


def kifli(name, amount, unit, prod) -> Ingredient:
    return Ingredient(name=name, amount=amount, unit=unit, source="kifli", kifli_product=prod)


def home(name, amount=None, unit=None) -> Ingredient:
    return Ingredient(name=name, amount=amount, unit=unit, source="home")


# Old ids on purpose not 1, 2, 3: the import gives new ones.
DISHES = {
    5: {
        "title": "Gulyás", "servings": 4, "steps": ["Hagymát pirítani", "Főzni"], "notes": "Csípős",
        "updated_at": "2026-11-20T10:15:00Z", "side": "needs_side", "meals": ["ebed", "vacsora"],
        "ingredients": [kifli("Joghurt", 200, "g", YOGHURT), home("Hagyma", 2, "db"), home("Só")],
    },
    9: {
        "title": "Kuszkusz", "servings": 2, "steps": [], "notes": "",
        "updated_at": "2026-11-21T08:00:00Z", "side": "is_side", "meals": [],
        "ingredients": [kifli("Liszt", 250, "g", FLOUR)],
    },
    12: {
        "title": "Rántotta", "servings": 1, "steps": ["Felütni"], "notes": "",
        "updated_at": "2026-11-22T07:30:00Z", "side": "none", "meals": ["reggeli"],
        "ingredients": [kifli("Tojás", 3, "db", EGGS)],
    },
}
MEALS = [
    {"id": "reggeli", "name": "Reggeli"},
    {"id": "ebed", "name": "Ebéd"},
    {"id": "vacsora", "name": "Vacsora"},
    {"id": "m_ab12cd34", "name": "Éjféli"},
    {"id": "tizorai", "name": "Tízórai"},
]
TEAM = [{"id": "me", "name": "Anna"}, {"id": "p_1a2b3c4d", "name": "Bence"}]
OVERRIDE = [home("Tojás", 2, "db")]
# (date, meal, not_cooking, entries); an entry is (leftover, old dish id, servings, cook, ingredients, ordered).
SLOTS = [
    ("2026-11-30", "ebed", False, [
        (False, 5, None, None, None, True),
        (False, 9, 3, "p_1a2b3c4d", None, False),
    ]),
    ("2026-11-30", "vacsora", True, []),
    ("2026-12-01", "reggeli", False, [(False, 12, None, None, OVERRIDE, False)]),
    ("2026-12-01", "ebed", False, [(True, 5, None, None, None, False), (True, None, None, None, None, False)]),
]
HISTORY = [("2026-11-25", "Uzsonna", False, [{"dish": "Palacsinta", "leftover": False}])]
SAMPLE_SUMMARY = dict(dishes=3, slots=4, entries=5, history=1, meals=5, team=2)


def sample_rows() -> dict[str, list[tuple]]:
    """The sample as raw SQLite rows; positions are written out of insertion order on purpose."""
    rows: dict[str, list[tuple]] = {k: [] for k in (
        "recipes", "recipe_meals", "ingredients", "meals", "team", "plan_slots", "plan_entries", "plan_history")}
    for old_id, d in DISHES.items():
        rows["recipes"].append((old_id, d["title"], d["servings"], json.dumps(d["steps"]), d["notes"],
                                d["updated_at"], d["side"]))
        for pos, meal in reversed(list(enumerate(d["meals"]))):
            rows["recipe_meals"].append((old_id, pos, meal))
        for pos, ing in reversed(list(enumerate(d["ingredients"]))):
            rows["ingredients"].append((
                old_id, pos, ing.name, ing.amount, ing.unit, ing.source,
                ing.kifli_product.model_dump_json() if ing.kifli_product else None))
    for pos, item in reversed(list(enumerate(MEALS))):
        rows["meals"].append((item["id"], pos, item["name"]))
    for pos, item in reversed(list(enumerate(TEAM))):
        rows["team"].append((item["id"], pos, item["name"]))
    for day, meal, not_cooking, entries in SLOTS:
        rows["plan_slots"].append((day, meal, int(not_cooking)))
        for pos, (leftover, dish, servings, cook, ingredients, ordered) in reversed(list(enumerate(entries))):
            rows["plan_entries"].append((
                day, meal, pos, int(leftover), dish, servings, cook,
                None if ingredients is None else json.dumps([i.model_dump(mode="json") for i in ingredients]),
                int(ordered)))
    for day, meal_name, not_cooking, entries in HISTORY:
        rows["plan_history"].append((day, meal_name, int(not_cooking), json.dumps(entries)))
    return rows


INSERTS = {
    "recipes": "INSERT INTO recipes (id, title, servings, steps_json, notes, updated_at, side)"
               " VALUES (?, ?, ?, ?, ?, ?, ?)",
    "recipe_meals": "INSERT INTO recipe_meals (recipe_id, position, meal_id) VALUES (?, ?, ?)",
    "ingredients": "INSERT INTO ingredients (recipe_id, position, name, amount, unit, source, kifli_product_json)"
                   " VALUES (?, ?, ?, ?, ?, ?, ?)",
    "meals": "INSERT INTO meals (id, position, name) VALUES (?, ?, ?)",
    "team": "INSERT INTO team (id, position, name) VALUES (?, ?, ?)",
    "plan_slots": "INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, ?, ?)",
    "plan_entries": "INSERT INTO plan_entries"
                    " (date, meal_id, position, leftover, recipe_id, servings, cook, ingredients_json, ordered)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    "plan_history": "INSERT INTO plan_history (date, meal_name, not_cooking, entries_json) VALUES (?, ?, ?, ?)",
}


def write_db(path: Path, rows: dict[str, list[tuple]], schema: str = OLD_SCHEMA) -> Path:
    """A SQLite file with `schema` and `rows`, written with foreign keys off (so orphans can be planted)."""
    conn = sqlite3.connect(path)
    try:
        conn.executescript(schema)
        with conn:
            for table, table_rows in rows.items():
                if table_rows:
                    conn.executemany(INSERTS[table], table_rows)
    finally:
        conn.close()
    return path


def write_sample(path: Path) -> Path:
    """The full sample file; also used by the spec's manual check."""
    return write_db(path, sample_rows())


@pytest.fixture
def sample(tmp_path) -> Path:
    return write_sample(tmp_path / "app.db")


# --- App fixtures ---------------------------------------------------------------------------


@pytest.fixture
def other(pg_url) -> int:
    return create_household(pg_url)


@pytest.fixture
def app(pg_url):
    return create_app(pg_url, FakeGateway(), today=lambda: TODAY,
                      current_household=lambda request: int(request.headers[HEADER]))


@pytest.fixture
def a(app):
    return TestClient(app, headers={HEADER: str(FIXED)})


@pytest.fixture
def b(app, other):
    return TestClient(app, headers={HEADER: str(other)})


def count(url, table, household) -> int:
    return query(url, f"SELECT count(*) FROM {table} WHERE household_id = %s", (household,))[0][0]  # nosemgrep


def counts(url, household) -> dict[str, int]:
    return {t: count(url, t, household) for t in ("recipes", "plan_slots", "plan_entries", "plan_history")}


EMPTY = {"recipes": 0, "plan_slots": 0, "plan_entries": 0, "plan_history": 0}


def new_ids(client) -> dict[int, int]:
    """Old dish id to new, matched by title."""
    by_title = {d["title"]: d["id"] for d in client.get("/api/recipes").json()}
    return {old: by_title[d["title"]] for old, d in DISHES.items()}


def make_dish(client, title, servings=2):
    r = client.post("/api/recipes", json={"title": title, "servings": servings})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def plan(client):
    r = client.get("/api/plan", params={"start": "2026-11-01", "end": "2026-12-31"})
    assert r.status_code == 200, r.text
    return r.json()


def expected_plan(ids: dict[int, int]) -> list[dict]:
    order = {m["id"]: pos for pos, m in enumerate(MEALS)}
    slots = sorted(SLOTS, key=lambda s: (s[0], order[s[1]]))
    return [
        {
            "date": day, "meal": meal, "not_cooking": not_cooking,
            "entries": [
                {"leftover": leftover, "dish": None if dish is None else ids[dish], "servings": servings,
                 "cook": cook,
                 "ingredients": None if ingredients is None else [i.model_dump(mode="json") for i in ingredients],
                 "ordered": ordered}
                for leftover, dish, servings, cook, ingredients, ordered in entries
            ],
        }
        for day, meal, not_cooking, entries in slots
    ]


def assert_sample_imported(client, url, household):
    ids = new_ids(client)
    listed = client.get("/api/recipes").json()
    assert [d["title"] for d in listed] == ["Gulyás", "Kuszkusz", "Rántotta"]
    for summary in listed:
        old = next(o for o, d in DISHES.items() if d["title"] == summary["title"])
        d = DISHES[old]
        assert summary == {
            "id": ids[old], "title": d["title"], "servings": d["servings"],
            "ingredient_count": len(d["ingredients"]), "updated_at": d["updated_at"], "meals": d["meals"],
            "side": d["side"],
        }
        full = client.get(f"/api/recipes/{ids[old]}").json()
        assert full == {
            "id": ids[old], "title": d["title"], "servings": d["servings"], "steps": d["steps"],
            "notes": d["notes"], "ingredients": [i.model_dump(mode="json") for i in d["ingredients"]],
            "updated_at": d["updated_at"], "meals": d["meals"], "side": d["side"],
        }
    assert client.get("/api/settings/meals").json() == MEALS
    assert client.get("/api/settings/team").json() == TEAM
    assert plan(client) == expected_plan(ids)
    history = query(
        url, "SELECT date, meal_name, not_cooking, entries_json FROM plan_history WHERE household_id = %s",
        (household,))
    assert [(r[0].isoformat(), r[1], r[2], r[3]) for r in history] == [
        (day, name, nc, entries) for day, name, nc, entries in HISTORY]
    return ids


# --- Round trip -----------------------------------------------------------------------------


def test_import_round_trips_dishes_plan_meals_team_and_history(pg_url, a, sample):
    summary = import_sqlite(sample, pg_url, FIXED)

    assert summary == ImportSummary(household=FIXED, **SAMPLE_SUMMARY)
    assert_sample_imported(a, pg_url, FIXED)


def test_imported_dishes_get_new_ids_and_creating_a_dish_still_works(pg_url, a, sample):
    import_sqlite(sample, pg_url, FIXED)
    ids = new_ids(a)

    # The ids come from the identity, so the next dish gets a new one.
    new = make_dish(a, "Új étel")
    assert new not in ids.values()
    assert a.get(f"/api/recipes/{new}").json()["title"] == "Új étel"
    # Entries point at the new ids.
    rows = query(pg_url, "SELECT DISTINCT recipe_id FROM plan_entries WHERE household_id = %s AND recipe_id IS NOT NULL",
                 (FIXED,))
    assert {r[0] for r in rows} == set(ids.values())


def test_import_works_when_another_household_has_dishes_and_a_plan(pg_url, a, b, other, sample):
    first = make_dish(b, "Másik háztartás étele")
    second = make_dish(b, "Még egy")
    put = b.put("/api/plan/2026-11-30/ebed", json={"entries": [{"dish": first}]})
    assert put.status_code == 200, put.text
    before_dishes = b.get("/api/recipes").json()
    before_plan = plan(b)

    import_sqlite(sample, pg_url, FIXED)

    ids = assert_sample_imported(a, pg_url, FIXED)
    assert not set(ids.values()) & {first, second}
    assert b.get("/api/recipes").json() == before_dishes
    assert plan(b) == before_plan
    assert b.get("/api/settings/meals").json() == DEFAULT_MEALS


def test_import_into_a_household_other_than_the_fixed_one(pg_url, a, b, other, sample):
    mine = make_dish(a, "Az enyém")

    summary = import_sqlite(sample, pg_url, other)

    assert summary.household == other
    assert_sample_imported(b, pg_url, other)
    assert [d["id"] for d in a.get("/api/recipes").json()] == [mine]
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS


def test_default_meals_and_team_already_written_do_not_block_and_are_replaced(pg_url, a, sample):
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS  # written on first use
    assert a.get("/api/settings/team").json() == DEFAULT_TEAM

    import_sqlite(sample, pg_url, FIXED)

    assert a.get("/api/settings/meals").json() == MEALS
    assert a.get("/api/settings/team").json() == TEAM
    assert count(pg_url, "meals", FIXED) == len(MEALS)


def test_empty_meals_and_team_in_the_file_leave_the_households_lists(pg_url, a, tmp_path):
    custom = [{"id": "reggeli", "name": "Reggeli"}, {"id": "ebed", "name": "Ebéd"}]
    assert a.put("/api/settings/meals", json=custom).status_code == 200
    rows = sample_rows()
    rows["meals"] = []
    rows["team"] = []

    summary = import_sqlite(write_db(tmp_path / "app.db", rows), pg_url, FIXED)

    assert (summary.meals, summary.team) == (0, 0)
    assert a.get("/api/settings/meals").json() == custom
    assert a.get("/api/settings/team").json() == DEFAULT_TEAM
    assert len(a.get("/api/recipes").json()) == 3


def test_the_sqlite_file_is_left_unchanged(pg_url, tmp_path, sample):
    digest = hashlib.sha256(sample.read_bytes()).hexdigest()
    mtime = sample.stat().st_mtime_ns
    listing = sorted(p.name for p in tmp_path.iterdir())

    import_sqlite(sample, pg_url, FIXED)

    assert hashlib.sha256(sample.read_bytes()).hexdigest() == digest
    assert sample.stat().st_mtime_ns == mtime
    assert sorted(p.name for p in tmp_path.iterdir()) == listing


# --- Refusals -------------------------------------------------------------------------------


def assert_unchanged(client, url, household, before_counts, meals):
    assert counts(url, household) == before_counts
    assert client.get("/api/settings/meals").json() == meals


def test_refuses_a_household_that_has_a_dish(pg_url, a, sample):
    make_dish(a, "Már itt van")
    before = counts(pg_url, FIXED)

    with pytest.raises(SqliteImportError, match="already has dishes or a plan"):
        import_sqlite(sample, pg_url, FIXED)

    assert_unchanged(a, pg_url, FIXED, before, DEFAULT_MEALS)


def test_refuses_a_household_that_has_only_a_plan_slot(pg_url, a, sample):
    assert a.put("/api/plan/2026-11-30/ebed", json={"not_cooking": True}).status_code == 200
    before = counts(pg_url, FIXED)
    assert before["plan_slots"] == 1 and before["recipes"] == 0

    with pytest.raises(SqliteImportError, match="already has dishes or a plan"):
        import_sqlite(sample, pg_url, FIXED)

    assert_unchanged(a, pg_url, FIXED, before, DEFAULT_MEALS)


def test_refuses_a_household_that_has_only_plan_history(pg_url, a, sample):
    a.get("/api/settings/meals")
    query(pg_url, "INSERT INTO plan_history (household_id, date, meal_name, not_cooking, entries_json)"
                  " VALUES (%s, '2026-11-01', 'Ebéd', false, '[]')", (FIXED,))
    before = counts(pg_url, FIXED)

    with pytest.raises(SqliteImportError, match="already has dishes or a plan"):
        import_sqlite(sample, pg_url, FIXED)

    assert_unchanged(a, pg_url, FIXED, before, DEFAULT_MEALS)


def test_refuses_a_household_that_does_not_exist(pg_url, sample):
    with pytest.raises(SqliteImportError, match="does not exist"):
        import_sqlite(sample, pg_url, 999)

    assert query(pg_url, "SELECT count(*) FROM recipes")[0][0] == 0
    assert query(pg_url, "SELECT count(*) FROM households WHERE id = 999")[0][0] == 0


# --- Failures leave nothing behind ----------------------------------------------------------


def orphan_entry(rows):
    rows["plan_entries"].append(("2026-11-30", "ebed", 9, 0, 77, None, None, None, 0))


def bad_override_json(rows):
    rows["plan_entries"].append(("2026-11-30", "ebed", 9, 0, 12, None, None, "not json", 0))


def servings_too_big_for_postgres(rows):
    # Valid for the models (an int of at least 1), rejected by the integer column: fails while writing.
    rows["plan_entries"].append(("2026-12-01", "reggeli", 9, 0, 5, 3_000_000_000, None, None, 0))


@pytest.mark.parametrize("spoil", [orphan_entry, bad_override_json, servings_too_big_for_postgres])
def test_a_failed_import_leaves_nothing_behind(pg_url, a, tmp_path, spoil):
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS
    rows = sample_rows()
    spoil(rows)
    bad = write_db(tmp_path / "bad.db", rows)

    with pytest.raises(Exception):
        import_sqlite(bad, pg_url, FIXED)

    assert counts(pg_url, FIXED) == EMPTY
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert a.get("/api/settings/team").json() == DEFAULT_TEAM

    # Nothing left over blocks a good import afterwards.
    import_sqlite(write_sample(tmp_path / "good.db"), pg_url, FIXED)
    assert_sample_imported(a, pg_url, FIXED)


@pytest.mark.parametrize("spoil", [orphan_entry, bad_override_json])
def test_invalid_data_is_reported_as_an_import_error(pg_url, tmp_path, spoil):
    rows = sample_rows()
    spoil(rows)

    with pytest.raises(SqliteImportError):
        import_sqlite(write_db(tmp_path / "bad.db", rows), pg_url, FIXED)


def test_an_ingredient_of_a_missing_dish_is_an_error(pg_url, tmp_path):
    rows = sample_rows()
    rows["ingredients"].append((404, 0, "Árva", None, None, "home", None))

    with pytest.raises(SqliteImportError):
        import_sqlite(write_db(tmp_path / "bad.db", rows), pg_url, FIXED)
    assert counts(pg_url, FIXED) == EMPTY


def test_an_entry_without_its_slot_is_an_error(pg_url, tmp_path):
    rows = sample_rows()
    rows["plan_entries"].append(("2026-12-05", "ebed", 0, 0, 5, None, None, None, 0))

    with pytest.raises(SqliteImportError):
        import_sqlite(write_db(tmp_path / "bad.db", rows), pg_url, FIXED)
    assert counts(pg_url, FIXED) == EMPTY


# --- File problems --------------------------------------------------------------------------


def test_a_missing_file_is_an_error_and_is_not_created(pg_url, tmp_path):
    missing = tmp_path / "nope.db"

    with pytest.raises(SqliteImportError):
        import_sqlite(missing, pg_url, FIXED)

    assert list(tmp_path.iterdir()) == []


def test_a_file_that_is_not_sqlite_is_an_error(pg_url, tmp_path):
    text = tmp_path / "notes.db"
    text.write_text("this is not a database\n" * 20)

    with pytest.raises(SqliteImportError):
        import_sqlite(text, pg_url, FIXED)
    assert counts(pg_url, FIXED) == EMPTY


def test_a_missing_table_is_named(pg_url, tmp_path):
    rows = sample_rows()
    del rows["plan_history"]
    path = write_db(tmp_path / "old.db", rows)
    conn = sqlite3.connect(path)
    conn.execute("DROP TABLE plan_history")
    conn.commit()
    conn.close()

    with pytest.raises(SqliteImportError, match="plan_history"):
        import_sqlite(path, pg_url, FIXED)
    assert counts(pg_url, FIXED) == EMPTY


def test_a_missing_column_is_named(pg_url, tmp_path):
    schema = OLD_SCHEMA.replace("    ordered INTEGER NOT NULL DEFAULT 0,\n", "")
    assert schema != OLD_SCHEMA
    rows = sample_rows()
    rows["plan_entries"] = []
    rows["plan_slots"] = []

    with pytest.raises(SqliteImportError, match="ordered"):
        import_sqlite(write_db(tmp_path / "old.db", rows, schema=schema), pg_url, FIXED)
    assert counts(pg_url, FIXED) == EMPTY


# --- The command ----------------------------------------------------------------------------


def test_command_prints_a_summary_and_exits_0(pg_url, a, sample, monkeypatch, capsys):
    monkeypatch.setenv("DATABASE_URL", pg_url)

    assert main([str(sample), "--household", str(FIXED)]) == 0

    out, err = capsys.readouterr()
    assert out == (f"imported into household {FIXED}: 3 dishes, 4 plan slots, 5 plan entries,"
                   " 1 history rows, 5 meals, 2 team members\n")
    assert err == ""
    assert_sample_imported(a, pg_url, FIXED)


def test_command_reports_a_refusal_on_stderr_and_exits_1(pg_url, a, sample, monkeypatch, capsys):
    make_dish(a, "Már itt van")
    monkeypatch.setenv("DATABASE_URL", pg_url)

    assert main([str(sample), "--household", str(FIXED)]) == 1

    out, err = capsys.readouterr()
    assert out == ""
    assert err.startswith("import failed: ")
    assert "already has dishes or a plan" in err
    assert pg_url not in err


def test_command_reports_a_missing_household_and_exits_1(pg_url, sample, monkeypatch, capsys):
    monkeypatch.setenv("DATABASE_URL", pg_url)

    assert main([str(sample), "--household", "999"]) == 1

    out, err = capsys.readouterr()
    assert out == ""
    assert err.startswith("import failed: ")
    assert pg_url not in out + err


def test_command_requires_the_household(pg_url, sample, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", pg_url)

    with pytest.raises(SystemExit) as exc:
        main([str(sample)])
    assert exc.value.code == 2
    assert counts(pg_url, FIXED) == EMPTY


def test_command_runs_as_a_module_from_the_backend_folder(pg_url, a, sample):
    env = {**os.environ, "DATABASE_URL": pg_url}

    result = subprocess.run(
        [sys.executable, "-m", "tools.import_sqlite", str(sample), "--household", str(FIXED)],
        cwd=BACKEND, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60,
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.startswith(f"imported into household {FIXED}: 3 dishes")
    assert_sample_imported(a, pg_url, FIXED)


def test_default_database_url_lives_in_app_db():
    import app.db as db
    import app.main as app_main

    assert db.DEFAULT_DATABASE_URL == app_main.DEFAULT_DATABASE_URL == LOCAL_SUPABASE_URL


# --- README ---------------------------------------------------------------------------------


def test_readme_explains_the_import_and_the_lan_exposure():
    text = (BACKEND.parent / "README.md").read_text()

    assert "python -m tools.import_sqlite" in text
    assert "--household" in text
    assert "orb config set docker.expose_ports_to_lan false" in text
    assert "a later feature imports it" not in text
