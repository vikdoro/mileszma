"""The app on Postgres: storage, configuration and what was removed.

Spec: docs/milestones/05-database/02-the-app-on-postgres.md
"""

import json
import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app.main as main
from app.main import create_app
from tests.fakes import YOGHURT
from tests.postgres import query

BACKEND = Path(__file__).resolve().parents[1]
LOCAL_SUPABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
UNREACHABLE_URL = "postgresql://postgres:postgres@127.0.0.1:1/nowhere"
TIMESTAMP = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")

DEFAULT_MEALS = [
    {"id": "reggeli", "name": "Reggeli"},
    {"id": "tizorai", "name": "Tízórai"},
    {"id": "ebed", "name": "Ebéd"},
    {"id": "uzsonna", "name": "Uzsonna"},
    {"id": "vacsora", "name": "Vacsora"},
]


def kifli_ing(name, amount, unit, prod):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


def home_ing(name, amount=None, unit=None):
    return {"name": name, "amount": amount, "unit": unit, "source": "home", "kifli_product": None}


def run_python(code: str, env: dict[str, str]) -> subprocess.CompletedProcess:
    """A separate Python process in backend/, as `uvicorn app.main:app` would start."""
    full_env = {k: v for k, v in os.environ.items() if k not in {"DATABASE_URL", "KIFLI_ENABLED", "KIFLI_APP_DB"}}
    full_env.update(env)
    return subprocess.run(
        [sys.executable, "-c", code], cwd=BACKEND, env=full_env,
        capture_output=True, text=True, timeout=60,
    )


# --- Configuration ----------------------------------------------------------------------------


def test_default_app_uses_database_url_and_ignores_kifli_app_db(monkeypatch, tmp_path, pg_url):
    monkeypatch.setattr(main, "DATA_DIR", tmp_path)
    monkeypatch.setenv("DATABASE_URL", pg_url)
    monkeypatch.setenv("KIFLI_APP_DB", str(tmp_path / "old.db"))
    monkeypatch.delenv("KIFLI_ENABLED", raising=False)

    client = TestClient(main._default_app())
    r = client.post("/api/recipes", json={"title": "Lecsó", "servings": 4})
    assert r.status_code == 201

    assert query(pg_url, "SELECT id, title FROM recipes") == [(r.json()["id"], "Lecsó")]
    assert list(tmp_path.iterdir()) == []  # no SQLite file, here or at KIFLI_APP_DB


def test_database_url_defaults_to_local_supabase(monkeypatch):
    seen = []
    monkeypatch.setattr(main, "create_app", lambda *a, **kw: seen.extend([*a[:1], *kw.values()][:1]))
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("KIFLI_ENABLED", raising=False)
    main._default_app()
    assert seen == [LOCAL_SUPABASE_URL]


def test_creating_the_app_does_not_touch_the_database():
    client = TestClient(create_app(UNREACHABLE_URL, None))
    assert client.get("/api/config").json() == {"kifli_enabled": False}


def test_importing_the_app_does_not_touch_the_database():
    result = run_python(
        "from fastapi.testclient import TestClient\n"
        "import app.main\n"
        "print(TestClient(app.main.app).get('/api/config').json())\n",
        {"DATABASE_URL": UNREACHABLE_URL},
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "{'kifli_enabled': False}"


def test_each_app_reads_and_writes_only_its_own_database(pg_url, pg_fresh_url):
    first = TestClient(create_app(pg_url, None))
    second = TestClient(create_app(pg_fresh_url, None))
    first.post("/api/recipes", json={"title": "Gulyás", "servings": 4})
    second.post("/api/recipes", json={"title": "Lecsó", "servings": 2})
    second.put("/api/settings/meals", json=[{"id": "ebed", "name": "Ebéd"}])

    assert [d["title"] for d in first.get("/api/recipes").json()] == ["Gulyás"]
    assert [d["title"] for d in second.get("/api/recipes").json()] == ["Lecsó"]
    assert first.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert query(pg_fresh_url, "SELECT title FROM recipes") == [("Lecsó",)]


# --- Restart ----------------------------------------------------------------------------------


def test_data_is_there_after_the_app_restarts(pg_url):
    client = TestClient(create_app(pg_url, None))
    dish = client.post("/api/recipes", json={
        "title": "Tzatziki", "servings": 4, "steps": ["Reszeld le"], "meals": ["vacsora"],
        "ingredients": [kifli_ing("Joghurt", 200, "g", YOGHURT), home_ing("Só")]}).json()
    client.put("/api/settings/team", json=[{"id": "me", "name": "Viktor"}, {"name": "Anna"}])
    client.put("/api/plan/2026-12-08/vacsora", json={"entries": [{"dish": dish["id"], "servings": 6}]})

    # A new process, as after a restart of the server.
    result = run_python(
        "import json\n"
        "from fastapi.testclient import TestClient\n"
        "from app.main import app\n"
        "c = TestClient(app)\n"
        f"print(json.dumps([c.get('/api/recipes/{dish['id']}').json(), c.get('/api/settings/team').json(),\n"
        "    c.get('/api/plan', params={'start': '2026-12-08', 'end': '2026-12-08'}).json()]))\n",
        {"DATABASE_URL": pg_url},
    )
    assert result.returncode == 0, result.stderr
    got_dish, got_team, got_plan = json.loads(result.stdout)
    assert got_dish == dish
    assert [p["name"] for p in got_team] == ["Viktor", "Anna"]
    assert got_plan == [{"date": "2026-12-08", "meal": "vacsora", "not_cooking": False, "entries": [
        {"leftover": False, "dish": dish["id"], "servings": 6, "cook": None, "ingredients": None, "ordered": False}]}]


# --- Defaults ---------------------------------------------------------------------------------


def test_default_meals_and_team_written_once_for_two_apps_on_one_database(pg_url):
    a = TestClient(create_app(pg_url, None))
    b = TestClient(create_app(pg_url, None))
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert b.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert b.get("/api/settings/team").json() == [{"id": "me", "name": "Én"}]
    assert query(pg_url, "SELECT count(*) FROM meals") == [(5,)]
    assert query(pg_url, "SELECT count(*) FROM team") == [(1,)]


# --- Stored as native Postgres values ---------------------------------------------------------


def test_json_columns_hold_json_values_and_sql_nulls(client, pg_url):
    dish = client.post("/api/recipes", json={
        "title": "Tzatziki", "servings": 4, "steps": ["Reszeld le", "Keverd össze"],
        "ingredients": [kifli_ing("Joghurt", 0.5, "kg", YOGHURT), home_ing("Só")]}).json()["id"]
    other = client.post("/api/recipes", json={"title": "Saláta", "servings": 2}).json()["id"]
    client.put("/api/plan/2026-12-01/ebed", json={"entries": [
        {"dish": dish, "ingredients": [home_ing("Uborka", 1, "pcs")]}, {"dish": other}, {"leftover": True}]})
    client.put("/api/settings/meals", json=[m for m in DEFAULT_MEALS if m["id"] != "ebed"])  # writes history

    assert query(pg_url, "SELECT jsonb_typeof(steps_json), steps_json FROM recipes WHERE id = %s", (dish,)) == [
        ("array", ["Reszeld le", "Keverd össze"])]
    assert query(pg_url, "SELECT jsonb_typeof(steps_json) FROM recipes WHERE id = %s", (other,)) == [("array",)]
    rows = query(pg_url, "SELECT name, amount, kifli_product_json IS NULL, jsonb_typeof(kifli_product_json),"
                         " kifli_product_json ->> 'name' FROM ingredients ORDER BY position")
    assert rows == [("Joghurt", 0.5, False, "object", YOGHURT.name), ("Só", None, True, None, None)]
    # The plan rows went to history when the meal was removed; save a new slot to look at entries.
    client.put("/api/plan/2026-12-02/vacsora", json={"entries": [
        {"dish": dish, "ingredients": [home_ing("Uborka", 1, "pcs")]}, {"dish": other}]})
    rows = query(pg_url, "SELECT recipe_id, ingredients_json IS NULL, jsonb_typeof(ingredients_json)"
                         " FROM plan_entries ORDER BY position")
    assert rows == [(dish, False, "array"), (other, True, None)]
    assert query(pg_url, "SELECT jsonb_typeof(entries_json), entries_json FROM plan_history") == [
        ("array", [{"dish": "Tzatziki", "leftover": False}, {"dish": "Saláta", "leftover": False},
                   {"dish": None, "leftover": True}])]


def test_plan_rows_use_dates_and_booleans(client, pg_url):
    dish = client.post("/api/recipes", json={"title": "Gulyás", "servings": 4}).json()["id"]
    client.put("/api/plan/2026-12-08/ebed", json={"entries": [{"dish": dish}, {"leftover": True}]})
    client.put("/api/plan/2026-12-09/vacsora", json={"not_cooking": True})
    assert query(pg_url, "SELECT date::text, meal_id, not_cooking FROM plan_slots ORDER BY date") == [
        ("2026-12-08", "ebed", False), ("2026-12-09", "vacsora", True)]
    assert query(pg_url, "SELECT leftover, ordered FROM plan_entries ORDER BY position") == [
        (False, False), (True, False)]


def test_updated_at_is_stored_as_the_save_time(client, pg_url):
    r = client.post("/api/recipes", json={"title": "Gulyás", "servings": 4})
    assert TIMESTAMP.match(r.json()["updated_at"])
    assert query(pg_url, "SELECT abs(extract(epoch FROM now() - updated_at)) < 60 FROM recipes") == [(True,)]
    listed = client.get("/api/recipes").json()
    assert listed[0]["updated_at"] == r.json()["updated_at"]


def test_updated_at_is_shown_in_utc_whole_seconds_whatever_the_session_time_zone(pg_url):
    (rid,), = query(
        pg_url,
        "INSERT INTO recipes (household_id, title, servings, steps_json, notes, updated_at)"
        " VALUES (1, 'Gulyás', 4, '[]', '', '2026-12-01T10:00:00.750+02:00') RETURNING id")

    # The same database, with the connection's time zone set by the URL.
    client = TestClient(create_app(pg_url + "?options=-c%20TimeZone%3DAmerica/New_York", None))
    assert client.get(f"/api/recipes/{rid}").json()["updated_at"] == "2026-12-01T08:00:00Z"
    assert client.get("/api/recipes").json()[0]["updated_at"] == "2026-12-01T08:00:00Z"


# --- Connections ------------------------------------------------------------------------------


def test_no_connection_is_left_in_a_transaction(client, pg_url):
    dish = client.post("/api/recipes", json={"title": "Gulyás", "servings": 4}).json()["id"]
    client.put("/api/plan/2099-01-01/ebed", json={"entries": [{"dish": dish}]})
    assert client.delete(f"/api/recipes/{dish}").status_code == 409
    assert client.put("/api/settings/meals", json=[{"id": "nope", "name": "X"}]).status_code == 422
    assert client.put("/api/plan/2099-01-01/nope", json={"entries": []}).status_code == 422
    assert client.get("/api/recipes/999").status_code == 404
    assert query(
        pg_url,
        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()"
        " AND state LIKE 'idle in transaction%%'") == [(0,)]


def test_a_failed_request_changes_nothing(client, pg_url):
    gulyas = client.post("/api/recipes", json={"title": "Gulyás", "servings": 4}).json()["id"]
    client.put("/api/plan/2026-01-01/ebed", json={"entries": [{"dish": gulyas}]})
    client.put("/api/plan/2099-01-01/vacsora", json={"entries": [{"dish": gulyas}]})
    before = [query(pg_url, f"SELECT * FROM {t} ORDER BY 1, 2") for t in ("plan_slots", "plan_history", "meals")]  # nosemgrep
    # Removing ebed (past only) and vacsora (in use later) together: rejected as a whole.
    keep = [m for m in DEFAULT_MEALS if m["id"] not in {"ebed", "vacsora"}]
    assert client.put("/api/settings/meals", json=keep).status_code == 409
    after = [query(pg_url, f"SELECT * FROM {t} ORDER BY 1, 2") for t in ("plan_slots", "plan_history", "meals")]  # nosemgrep
    assert after == before


# --- What is gone -----------------------------------------------------------------------------


def app_sources() -> dict[str, str]:
    return {str(p.relative_to(BACKEND)): p.read_text() for p in sorted((BACKEND / "app").rglob("*.py"))}


def test_no_sqlite_left_in_the_app():
    for name, text in app_sources().items():
        assert "sqlite" not in text.lower(), name
        assert "KIFLI_APP_DB" not in text, name
        assert not re.search(r"create\s+table", text, re.IGNORECASE), name
        assert "PRAGMA" not in text, name


def test_db_module_has_no_schema_or_column_checks():
    import app.db as db

    assert not hasattr(db, "SCHEMA")
    assert not hasattr(db, "migrate")


def test_psycopg_with_pool_is_a_main_dependency():
    project = tomllib.loads((BACKEND / "pyproject.toml").read_text())
    main_deps = [d for d in project["project"]["dependencies"] if d.startswith("psycopg")]
    assert len(main_deps) == 1
    extras = set(re.search(r"\[(.*?)\]", main_deps[0]).group(1).replace(" ", "").split(","))
    assert {"binary", "pool"} <= extras
    dev = project.get("dependency-groups", {}).get("dev", [])
    assert not [d for d in dev if d.startswith("psycopg")]


@pytest.mark.parametrize("path", ["README.md", "docs/recipe-cart-app.md"])
def test_docs_describe_postgres_not_sqlite(path):
    text = (BACKEND.parent / path).read_text()
    assert "DATABASE_URL" in text
    assert "KIFLI_APP_DB" not in text
    assert "Postgres" in text
