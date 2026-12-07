"""Dish fields: meals it suits and side. See docs/milestones/01-meal-planner/02-dish-fields-meals-and-side.md."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import FakeGateway


def new_client(db_url) -> TestClient:
    return TestClient(create_app(db_url, FakeGateway()))


def dish(**over):
    body = {"title": "Paprikás csirke", "servings": 4}
    body.update(over)
    return body


# --- Create and update ----------------------------------------------------------------------


def test_create_with_only_title_and_servings(client):
    r = client.post("/api/recipes", json={"title": "Rántotta", "servings": 2})
    assert r.status_code == 201
    created = r.json()
    assert created["title"] == "Rántotta"
    assert created["servings"] == 2
    assert created["ingredients"] == []
    assert created["steps"] == []
    assert created["notes"] == ""
    assert created["meals"] == []
    assert created["side"] == "none"
    assert client.get(f"/api/recipes/{created['id']}").json() == created


def test_create_returns_and_stores_meals_and_side(client):
    r = client.post("/api/recipes", json=dish(meals=["vacsora", "ebed"], side="needs_side"))
    assert r.status_code == 201
    created = r.json()
    assert created["meals"] == ["vacsora", "ebed"]
    assert created["side"] == "needs_side"
    assert client.get(f"/api/recipes/{created['id']}").json() == created


@pytest.mark.parametrize("side", ["none", "is_side", "needs_side"])
def test_all_side_values_accepted(client, side):
    r = client.post("/api/recipes", json=dish(side=side))
    assert r.status_code == 201
    assert r.json()["side"] == side


def test_update_replaces_meals_and_side(client):
    rid = client.post("/api/recipes", json=dish(meals=["ebed", "vacsora"], side="needs_side")).json()["id"]
    r = client.put(f"/api/recipes/{rid}", json=dish(meals=["reggeli"], side="is_side"))
    assert r.status_code == 200
    assert r.json()["meals"] == ["reggeli"]
    assert r.json()["side"] == "is_side"
    got = client.get(f"/api/recipes/{rid}").json()
    assert got["meals"] == ["reggeli"]
    assert got["side"] == "is_side"

    r = client.put(f"/api/recipes/{rid}", json=dish(meals=[], side="none"))
    assert r.status_code == 200
    got = client.get(f"/api/recipes/{rid}").json()
    assert got["meals"] == []
    assert got["side"] == "none"


def test_update_omitting_fields_resets_to_defaults(client):
    rid = client.post("/api/recipes", json=dish(meals=["ebed"], side="needs_side")).json()["id"]
    r = client.put(f"/api/recipes/{rid}", json=dish())
    assert r.status_code == 200
    assert r.json()["meals"] == []
    assert r.json()["side"] == "none"


def test_meals_accept_a_newly_added_meal(client):
    saved = client.put("/api/settings/meals", json=[{"id": "ebed", "name": "Ebéd"}, {"name": "Éjféli nasi"}]).json()
    new_id = saved[1]["id"]
    r = client.post("/api/recipes", json=dish(meals=[new_id]))
    assert r.status_code == 201
    assert r.json()["meals"] == [new_id]


def test_meals_and_side_survive_restart(pg_url):
    db = pg_url
    rid = new_client(db).post("/api/recipes", json=dish(meals=["ebed"], side="is_side")).json()["id"]
    got = new_client(db).get(f"/api/recipes/{rid}").json()
    assert got["meals"] == ["ebed"]
    assert got["side"] == "is_side"


def test_list_includes_meals_and_side(client):
    client.post("/api/recipes", json=dish(title="Kuszkusz", side="is_side"))
    client.post("/api/recipes", json=dish(title="Lecsó", meals=["ebed", "vacsora"], side="needs_side"))
    rows = client.get("/api/recipes").json()
    assert [(r["title"], r["meals"], r["side"]) for r in rows] == [
        ("Kuszkusz", [], "is_side"),
        ("Lecsó", ["ebed", "vacsora"], "needs_side"),
    ]
    assert set(rows[0]) == {"id", "title", "servings", "ingredient_count", "updated_at", "meals", "side"}


def test_deleting_a_dish_still_works(client):
    rid = client.post("/api/recipes", json=dish(meals=["ebed"])).json()["id"]
    assert client.delete(f"/api/recipes/{rid}").status_code == 204
    assert client.get(f"/api/recipes/{rid}").status_code == 404
    assert client.get("/api/recipes").json() == []


# --- Errors ---------------------------------------------------------------------------------


@pytest.mark.parametrize("side", ["", "side", "Needs_side", "is a side", None, 1])
def test_unknown_side_rejected(client, side):
    r = client.post("/api/recipes", json=dish(side=side))
    assert r.status_code == 422
    assert client.get("/api/recipes").json() == []


def test_unknown_meal_rejected_on_create(client):
    r = client.post("/api/recipes", json=dish(meals=["ebed", "brunch"]))
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_meal"}
    assert client.get("/api/recipes").json() == []


def test_unknown_meal_rejected_on_update_and_nothing_changes(client):
    created = client.post("/api/recipes", json=dish(meals=["ebed"], side="needs_side")).json()
    r = client.put(f"/api/recipes/{created['id']}", json=dish(title="Más", meals=["brunch"]))
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_meal"}
    assert client.get(f"/api/recipes/{created['id']}").json() == created


def test_removed_meal_is_unknown_for_new_saves(client):
    client.put("/api/settings/meals", json=[{"id": "ebed", "name": "Ebéd"}])
    r = client.post("/api/recipes", json=dish(meals=["vacsora"]))
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_meal"}


def test_duplicate_meal_rejected(client):
    r = client.post("/api/recipes", json=dish(meals=["ebed", "ebed"]))
    assert r.status_code == 422
    assert r.json() == {"detail": "duplicate_meal"}


@pytest.mark.parametrize("meals", ["ebed", [1], [None], {"ebed": True}])
def test_malformed_meals_rejected(client, meals):
    r = client.post("/api/recipes", json=dish(meals=meals))
    assert r.status_code == 422


def test_unknown_meal_on_missing_dish_is_404(client):
    r = client.put("/api/recipes/999", json=dish(meals=["ebed"]))
    assert r.status_code == 404
