"""Removing meals and team members safely.

See docs/milestones/01-meal-planner/04-removing-meals-and-team-members-safely.md.
"""

import json
import sqlite3
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import FakeGateway

TODAY = date(2026, 12, 10)
TODAY_S = "2026-12-10"
LATER = "2026-12-12"
YESTERDAY = "2026-12-09"
PAST = "2026-12-01"

MEAL_IDS = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"]


def new_client(db_path) -> TestClient:
    return TestClient(create_app(str(db_path), FakeGateway(), today=lambda: TODAY))


@pytest.fixture
def db(tmp_path):
    return tmp_path / "removals.db"


@pytest.fixture
def client(db):
    return new_client(db)


# --- Helpers --------------------------------------------------------------------------------


def make_dish(client, title, servings=4, meals=None):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "meals": meals or []})
    assert r.status_code == 201
    return r.json()["id"]


def add_cook(client, name="Anna"):
    team = client.get("/api/settings/team").json()
    r = client.put("/api/settings/team", json=team + [{"name": name}])
    assert r.status_code == 200
    return r.json()[-1]["id"]


def put_slot(client, body, day, meal="ebed"):
    r = client.put(f"/api/plan/{day}/{meal}", json=body)
    assert r.status_code == 200
    return r.json()


def get_range(client, start="2026-11-01", end="2026-12-31"):
    r = client.get("/api/plan", params={"start": start, "end": end})
    assert r.status_code == 200
    return r.json()


def meals(client):
    return client.get("/api/settings/meals").json()


def meals_without(client, *ids):
    return [m for m in meals(client) if m["id"] not in ids]


def history(db):
    conn = sqlite3.connect(db)
    try:
        rows = conn.execute(
            "SELECT date, meal_name, not_cooking, entries_json FROM plan_history ORDER BY date, id"
        ).fetchall()
    finally:
        conn.close()
    return [(d, name, nc, json.loads(entries)) for d, name, nc, entries in rows]


def snapshot(client, db):
    return {
        "meals": meals(client),
        "team": client.get("/api/settings/team").json(),
        "plan": get_range(client),
        "dishes": client.get("/api/recipes").json(),
        "history": history(db),
    }


# --- Meals: blocked -------------------------------------------------------------------------


def test_meal_with_slot_today_cannot_be_removed(client, db):
    gulyas = make_dish(client, "Gulyás", meals=["ebed"])
    put_slot(client, {"entries": [{"dish": gulyas}]}, TODAY_S)
    before = snapshot(client, db)

    r = client.put("/api/settings/meals", json=meals_without(client, "ebed"))
    assert r.status_code == 409
    assert r.json() == {"detail": {
        "code": "meal_in_use",
        "items": [{"id": "ebed", "name": "Ebéd", "dates": [TODAY_S]}],
    }}
    assert snapshot(client, db) == before


def test_meal_in_use_lists_only_active_dates_sorted(client):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": gulyas}]}, LATER)
    put_slot(client, {"not_cooking": True}, TODAY_S)
    put_slot(client, {"entries": [{"dish": gulyas}]}, PAST)
    put_slot(client, {"entries": [{"leftover": True}]}, "2027-01-05")

    r = client.put("/api/settings/meals", json=meals_without(client, "ebed"))
    assert r.status_code == 409
    assert r.json()["detail"]["items"] == [
        {"id": "ebed", "name": "Ebéd", "dates": [TODAY_S, LATER, "2027-01-05"]},
    ]


def test_leftovers_only_slot_on_active_day_blocks(client):
    put_slot(client, {"entries": [{"leftover": True}]}, LATER, meal="vacsora")
    r = client.put("/api/settings/meals", json=meals_without(client, "vacsora"))
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "meal_in_use"


def test_several_blocked_meals_in_setting_order_with_stored_names(client, db):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": gulyas}]}, LATER, meal="vacsora")
    put_slot(client, {"entries": [{"dish": gulyas}]}, TODAY_S, meal="reggeli")
    put_slot(client, {"entries": [{"dish": gulyas}]}, PAST, meal="uzsonna")  # past only: not blocked
    before = snapshot(client, db)

    # Removes vacsora, reggeli and uzsonna, and tries to rename ebed at the same time.
    body = [{"id": "tizorai", "name": "Tízórai"}, {"id": "ebed", "name": "Ebédke"}]
    r = client.put("/api/settings/meals", json=body)
    assert r.status_code == 409
    assert r.json()["detail"] == {
        "code": "meal_in_use",
        "items": [
            {"id": "reggeli", "name": "Reggeli", "dates": [TODAY_S]},
            {"id": "vacsora", "name": "Vacsora", "dates": [LATER]},
        ],
    }
    assert snapshot(client, db) == before


def test_empty_slot_row_does_not_block(client, db):
    # Deleting a dish now removes the slots it empties (M2 feature 3), so an empty row is made directly.
    conn = sqlite3.connect(db)
    try:
        with conn:
            conn.execute("INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, 'ebed', 0)", (LATER,))
            conn.execute("INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, 'ebed', 0)", (PAST,))
    finally:
        conn.close()

    r = client.put("/api/settings/meals", json=meals_without(client, "ebed"))
    assert r.status_code == 200
    assert history(db) == []


def test_validation_errors_win_over_in_use(client):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": gulyas}]}, TODAY_S)
    r = client.put("/api/settings/meals", json=[{"id": "brunch", "name": "Brunch"}])
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_id"}


# --- Meals: removed, history ----------------------------------------------------------------


def test_past_only_meal_removed_and_history_written(client, db):
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")
    put_slot(client, {"entries": [{"dish": gulyas, "servings": 6}, {"leftover": True, "dish": salata},
                                  {"leftover": True}]}, PAST)
    put_slot(client, {"not_cooking": True}, YESTERDAY)
    put_slot(client, {"entries": [{"dish": salata}]}, YESTERDAY, meal="vacsora")
    put_slot(client, {"entries": [{"dish": gulyas}]}, LATER, meal="vacsora")
    renamed = [dict(m, name="Ebédke") if m["id"] == "ebed" else m for m in meals(client)]
    assert client.put("/api/settings/meals", json=renamed).status_code == 200

    body = meals_without(client, "ebed")
    r = client.put("/api/settings/meals", json=body)
    assert r.status_code == 200
    assert r.json() == body

    expected_history = [
        (PAST, "Ebédke", 0, [
            {"dish": "Gulyás", "leftover": False},
            {"dish": "Saláta", "leftover": True},
            {"dish": None, "leftover": True},
        ]),
        (YESTERDAY, "Ebédke", 1, []),
    ]
    assert history(db) == expected_history
    remaining = [(s["date"], s["meal"]) for s in get_range(client)]
    assert remaining == [(YESTERDAY, "vacsora"), (LATER, "vacsora")]
    assert [(s["date"], s["meal"]) for s in get_range(new_client(db))] == remaining

    # The removed meal's slot rows are gone from the database, not just hidden.
    conn = sqlite3.connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM plan_slots WHERE meal_id = 'ebed'").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM plan_entries WHERE meal_id = 'ebed'").fetchone()[0] == 0
    finally:
        conn.close()

    # History is a name-only record: later dish changes don't touch it. (Gulyás is still used on LATER,
    # so Saláta, used only on YESTERDAY, is the one deleted; that adds its own row, M2 feature 3.)
    client.put(f"/api/recipes/{salata}", json={"title": "Zöldsaláta", "servings": 4})
    assert client.delete(f"/api/recipes/{salata}").status_code == 204
    assert history(db) == expected_history + [
        (YESTERDAY, "Vacsora", 0, [{"dish": "Zöldsaláta", "leftover": False}]),
    ]


def test_meal_without_slots_removed_leaves_no_history(client, db):
    r = client.put("/api/settings/meals", json=meals_without(client, "tizorai", "uzsonna"))
    assert r.status_code == 200
    assert [m["id"] for m in r.json()] == ["reggeli", "ebed", "vacsora"]
    assert history(db) == []


def test_history_table_exists_on_fresh_database(client, db):
    conn = sqlite3.connect(db)
    try:
        cols = [row[1] for row in conn.execute("PRAGMA table_info(plan_history)")]
    finally:
        conn.close()
    assert cols == ["id", "date", "meal_name", "not_cooking", "entries_json"]


# --- Meals: dishes --------------------------------------------------------------------------


def test_removed_meal_dropped_from_dish_meals(client, db):
    both = make_dish(client, "Gulyás", meals=["ebed", "vacsora"])
    only = make_dish(client, "Rántotta", meals=["ebed"])
    other = make_dish(client, "Zabkása", meals=["reggeli"])
    before = {i: client.get(f"/api/recipes/{i}").json() for i in (both, only, other)}

    r = client.put("/api/settings/meals", json=meals_without(client, "ebed"))
    assert r.status_code == 200

    after = {i: client.get(f"/api/recipes/{i}").json() for i in (both, only, other)}
    assert after[both]["meals"] == ["vacsora"]
    assert after[only]["meals"] == []
    assert after[other] == before[other]
    for i in (both, only):
        assert after[i]["updated_at"] == before[i]["updated_at"]
    listed = {d["id"]: d["meals"] for d in client.get("/api/recipes").json()}
    assert listed == {both: ["vacsora"], only: [], other: ["reggeli"]}
    restarted = new_client(db)
    assert restarted.get(f"/api/recipes/{both}").json()["meals"] == ["vacsora"]


def test_blocked_removal_keeps_dish_meals(client):
    gulyas = make_dish(client, "Gulyás", meals=["ebed"])
    put_slot(client, {"entries": [{"dish": gulyas}]}, LATER)
    assert client.put("/api/settings/meals", json=meals_without(client, "ebed")).status_code == 409
    assert client.get(f"/api/recipes/{gulyas}").json()["meals"] == ["ebed"]


# --- Team -----------------------------------------------------------------------------------


def test_cook_on_active_day_cannot_be_removed(client, db):
    gulyas = make_dish(client, "Gulyás")
    anna = add_cook(client)
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]}, TODAY_S)
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]}, LATER, meal="vacsora")
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]}, PAST)
    before = snapshot(client, db)

    r = client.put("/api/settings/team", json=[{"id": "me", "name": "Én"}])
    assert r.status_code == 409
    assert r.json() == {"detail": {
        "code": "cook_in_use",
        "items": [{"id": anna, "name": "Anna", "dates": [TODAY_S, LATER]}],
    }}
    assert snapshot(client, db) == before


def test_several_blocked_cooks_in_team_order(client):
    gulyas = make_dish(client, "Gulyás")
    anna = add_cook(client, "Anna")
    bela = add_cook(client, "Béla")
    put_slot(client, {"entries": [{"dish": gulyas, "cook": bela}]}, TODAY_S)
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]}, LATER)

    r = client.put("/api/settings/team", json=[{"id": "me", "name": "Én"}])
    assert r.status_code == 409
    assert r.json()["detail"]["items"] == [
        {"id": anna, "name": "Anna", "dates": [LATER]},
        {"id": bela, "name": "Béla", "dates": [TODAY_S]},
    ]


def test_past_only_cook_removed_and_placements_fall_back(client, db):
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")
    anna = add_cook(client, "Anna")
    bela = add_cook(client, "Béla")
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}, {"dish": salata, "cook": bela}]}, PAST)
    put_slot(client, {"entries": [{"dish": salata, "cook": bela}]}, LATER)

    r = client.put("/api/settings/team", json=[{"id": "me", "name": "Én"}, {"id": bela, "name": "Béla"}])
    assert r.status_code == 200

    expected = [
        {"date": PAST, "meal": "ebed", "not_cooking": False, "entries": [
            {"leftover": False, "dish": gulyas, "servings": None, "cook": None, "ingredients": None, "ordered": False},
            {"leftover": False, "dish": salata, "servings": None, "cook": bela, "ingredients": None, "ordered": False},
        ]},
        {"date": LATER, "meal": "ebed", "not_cooking": False, "entries": [
            {"leftover": False, "dish": salata, "servings": None, "cook": bela, "ingredients": None, "ordered": False},
        ]},
    ]
    assert get_range(client) == expected
    assert get_range(new_client(db)) == expected
    conn = sqlite3.connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM plan_entries WHERE cook = ?", (anna,)).fetchone()[0] == 0
    finally:
        conn.close()


def test_removing_main_user_with_default_cook_placements_is_allowed(client):
    gulyas = make_dish(client, "Gulyás")
    anna = add_cook(client, "Anna")
    put_slot(client, {"entries": [{"dish": gulyas}]}, LATER)  # cook null = main user
    r = client.put("/api/settings/team", json=[{"id": anna, "name": "Anna"}])
    assert r.status_code == 200
    assert get_range(client)[0]["entries"][0]["cook"] is None


def test_team_validation_errors_win_over_in_use(client):
    gulyas = make_dish(client, "Gulyás")
    anna = add_cook(client)
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]}, TODAY_S)
    r = client.put("/api/settings/team", json=[{"id": "p_nobody", "name": "X"}])
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_id"}
    r = client.put("/api/settings/team", json=[])
    assert r.status_code == 422


def test_reorder_and_rename_never_blocked(client):
    gulyas = make_dish(client, "Gulyás")
    anna = add_cook(client)
    put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]}, TODAY_S)
    r = client.put("/api/settings/team", json=[{"id": anna, "name": "Anni"}, {"id": "me", "name": "Én"}])
    assert r.status_code == 200
    r = client.put("/api/settings/meals", json=list(reversed(meals(client))) + [{"name": "Éjféli nasi"}])
    assert r.status_code == 200
