"""Meals and team settings API. See docs/milestones/01-meal-planner/01-meals-and-team-settings-api.md."""

import re
import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import FakeGateway

DEFAULT_MEALS = [
    {"id": "reggeli", "name": "Reggeli"},
    {"id": "tizorai", "name": "Tízórai"},
    {"id": "ebed", "name": "Ebéd"},
    {"id": "uzsonna", "name": "Uzsonna"},
    {"id": "vacsora", "name": "Vacsora"},
]
DEFAULT_TEAM = [{"id": "me", "name": "Én"}]


def new_client(db_path) -> TestClient:
    return TestClient(create_app(str(db_path), FakeGateway()))


# --- Defaults -------------------------------------------------------------------------------


def test_fresh_database_defaults(client):
    r = client.get("/api/settings/meals")
    assert r.status_code == 200
    assert r.json() == DEFAULT_MEALS
    r = client.get("/api/settings/team")
    assert r.status_code == 200
    assert r.json() == DEFAULT_TEAM


def test_existing_recipes_database_gets_defaults_and_keeps_recipes(tmp_path):
    db = tmp_path / "old.db"
    conn = sqlite3.connect(db)
    conn.executescript("""
        CREATE TABLE recipes (id INTEGER PRIMARY KEY, title TEXT NOT NULL, servings INTEGER NOT NULL,
            steps_json TEXT NOT NULL, notes TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE ingredients (id INTEGER PRIMARY KEY,
            recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
            position INTEGER NOT NULL, name TEXT NOT NULL, amount REAL, unit TEXT,
            source TEXT NOT NULL, kifli_product_json TEXT);
        INSERT INTO recipes VALUES (1, 'Gulyás', 4, '[]', '', '2026-12-01T10:00:00Z');
    """)
    conn.commit()
    conn.close()

    client = new_client(db)
    assert client.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert client.get("/api/settings/team").json() == DEFAULT_TEAM
    recipe = client.get("/api/recipes/1").json()
    assert recipe["title"] == "Gulyás"


# --- Meals ----------------------------------------------------------------------------------


def test_rename_reorder_add_remove_meals(client):
    body = [
        {"id": "vacsora", "name": "Vacsi"},
        {"id": "ebed", "name": "Ebéd"},
        {"name": "Éjféli nasi"},
        {"id": "reggeli", "name": "Reggeli"},
    ]
    r = client.put("/api/settings/meals", json=body)
    assert r.status_code == 200
    saved = r.json()
    assert [m["name"] for m in saved] == ["Vacsi", "Ebéd", "Éjféli nasi", "Reggeli"]
    assert [m["id"] for m in saved][:2] == ["vacsora", "ebed"]
    assert saved[3]["id"] == "reggeli"
    new_id = saved[2]["id"]
    assert re.fullmatch(r"m_[0-9a-f]{8}", new_id)
    assert set(saved[0]) == {"id", "name"}
    assert client.get("/api/settings/meals").json() == saved


def test_new_meal_ids_are_unique(client):
    body = DEFAULT_MEALS + [{"name": "Egy"}, {"id": None, "name": "Kettő"}]
    saved = client.put("/api/settings/meals", json=body).json()
    ids = [m["id"] for m in saved]
    assert len(set(ids)) == len(ids) == 7
    assert ids[:5] == [m["id"] for m in DEFAULT_MEALS]


def test_new_meal_keeps_id_on_later_save(client):
    saved = client.put("/api/settings/meals", json=DEFAULT_MEALS + [{"name": "Nasi"}]).json()
    nasi = saved[-1]
    again = client.put("/api/settings/meals", json=[{**nasi, "name": "Esti nasi"}, DEFAULT_MEALS[0]]).json()
    assert again == [{"id": nasi["id"], "name": "Esti nasi"}, DEFAULT_MEALS[0]]


def test_meal_names_are_stripped(client):
    saved = client.put("/api/settings/meals", json=[{"id": "ebed", "name": "  Ebéd  "}]).json()
    assert saved == [{"id": "ebed", "name": "Ebéd"}]


# --- Team -----------------------------------------------------------------------------------


def test_rename_add_reorder_remove_team(client):
    saved = client.put("/api/settings/team", json=[
        {"id": "me", "name": "Viktor"}, {"name": "Párom"}, {"name": "Nagyi"}]).json()
    assert [p["name"] for p in saved] == ["Viktor", "Párom", "Nagyi"]
    assert saved[0]["id"] == "me"
    for p in saved[1:]:
        assert re.fullmatch(r"p_[0-9a-f]{8}", p["id"])
    assert saved[1]["id"] != saved[2]["id"]

    partner, granny = saved[1], saved[2]
    r = client.put("/api/settings/team", json=[partner, {"id": "me", "name": "Viktor"}])
    assert r.status_code == 200
    assert r.json() == [partner, {"id": "me", "name": "Viktor"}]
    assert client.get("/api/settings/team").json() == [partner, {"id": "me", "name": "Viktor"}]
    assert granny["id"] not in [p["id"] for p in client.get("/api/settings/team").json()]


def test_lists_are_independent(client):
    client.put("/api/settings/meals", json=[{"id": "ebed", "name": "Ebéd"}])
    assert client.get("/api/settings/team").json() == DEFAULT_TEAM
    client.put("/api/settings/team", json=[{"id": "me", "name": "Viktor"}, {"name": "Párom"}])
    assert client.get("/api/settings/meals").json() == [{"id": "ebed", "name": "Ebéd"}]


def test_ids_are_per_list(client):
    # A meal id is not a team id, and vice versa.
    r = client.put("/api/settings/team", json=[{"id": "ebed", "name": "X"}])
    assert r.status_code == 422
    r = client.put("/api/settings/meals", json=[{"id": "me", "name": "X"}])
    assert r.status_code == 422


# --- Persistence ----------------------------------------------------------------------------


def test_changes_survive_restart(tmp_path):
    db = tmp_path / "app.db"
    first = new_client(db)
    meals = first.put("/api/settings/meals", json=[
        {"id": "uzsonna", "name": "Uzsi"}, {"name": "Éjféli nasi"}, {"id": "reggeli", "name": "Reggeli"}]).json()
    team = first.put("/api/settings/team", json=[{"id": "me", "name": "Viktor"}, {"name": "Párom"}]).json()

    second = new_client(db)
    assert second.get("/api/settings/meals").json() == meals
    assert second.get("/api/settings/team").json() == team


def test_defaults_not_readded_after_restart(tmp_path):
    db = tmp_path / "app.db"
    new_client(db).put("/api/settings/meals", json=[{"id": "ebed", "name": "Ebéd"}])
    assert new_client(db).get("/api/settings/meals").json() == [{"id": "ebed", "name": "Ebéd"}]


# --- Validation -----------------------------------------------------------------------------


@pytest.mark.parametrize("path, before", [("/api/settings/meals", DEFAULT_MEALS),
                                          ("/api/settings/team", DEFAULT_TEAM)])
@pytest.mark.parametrize("body", [
    [],
    [{"name": ""}],
    [{"name": "   "}],
    [{"name": "a" * 101}],
    [{"id": None}],
    {"name": "not a list"},
], ids=["empty-list", "empty-name", "blank-name", "long-name", "missing-name", "not-a-list"])
def test_invalid_body_rejected_and_nothing_saved(client, path, before, body):
    r = client.put(path, json=body)
    assert r.status_code == 422
    assert client.get(path).json() == before


def test_name_of_100_chars_accepted(client):
    r = client.put("/api/settings/meals", json=[{"id": "ebed", "name": "a" * 100}])
    assert r.status_code == 200


def test_empty_name_among_valid_items_rejected(client):
    body = [{"id": "ebed", "name": "Ebédke"}, {"id": "vacsora", "name": ""}]
    assert client.put("/api/settings/meals", json=body).status_code == 422
    assert client.get("/api/settings/meals").json() == DEFAULT_MEALS


@pytest.mark.parametrize("path, before, known", [("/api/settings/meals", DEFAULT_MEALS, "ebed"),
                                                 ("/api/settings/team", DEFAULT_TEAM, "me")])
def test_unknown_id_rejected(client, path, before, known):
    r = client.put(path, json=[{"id": known, "name": "Renamed"}, {"id": "nope", "name": "X"}])
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_id"}
    assert client.get(path).json() == before


@pytest.mark.parametrize("path, before, known", [("/api/settings/meals", DEFAULT_MEALS, "ebed"),
                                                 ("/api/settings/team", DEFAULT_TEAM, "me")])
def test_duplicate_id_rejected(client, path, before, known):
    r = client.put(path, json=[{"id": known, "name": "A"}, {"id": known, "name": "B"}])
    assert r.status_code == 422
    assert r.json() == {"detail": "duplicate_id"}
    assert client.get(path).json() == before
