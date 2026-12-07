"""Deleting a dish that is used in the plan.

See docs/milestones/02-dishes-and-ingredients/03-deleting-a-dish-used-in-the-plan.md.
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

OVERRIDE = [{"name": "Hagyma", "amount": 2, "unit": "pcs", "source": "home", "kifli_product": None}]


def new_client(db_path) -> TestClient:
    return TestClient(create_app(str(db_path), FakeGateway(), today=lambda: TODAY))


@pytest.fixture
def db(tmp_path):
    return tmp_path / "dish-deletion.db"


@pytest.fixture
def client(db):
    return new_client(db)


# --- Helpers --------------------------------------------------------------------------------


def make_dish(client, title, servings=4):
    r = client.post("/api/recipes", json={"title": title, "servings": servings})
    assert r.status_code == 201
    return r.json()["id"]


def put_slot(client, body, day, meal="ebed"):
    r = client.put(f"/api/plan/{day}/{meal}", json=body)
    assert r.status_code == 200
    return r.json()


def get_range(client, start="2026-11-01", end="2027-01-31"):
    r = client.get("/api/plan", params={"start": start, "end": end})
    assert r.status_code == 200
    return r.json()


def placement(dish, servings=None, cook=None, ingredients=None):
    return {"leftover": False, "dish": dish, "servings": servings, "cook": cook, "ingredients": ingredients,
            "ordered": False}


def leftover(dish=None):
    return {"leftover": True, "dish": dish, "servings": None, "cook": None, "ingredients": None, "ordered": False}


def slot(entries, day, meal="ebed", not_cooking=False):
    return {"date": day, "meal": meal, "not_cooking": not_cooking, "entries": entries}


def sql(db, query, params=()):
    conn = sqlite3.connect(db)
    try:
        with conn:
            return conn.execute(query, params).fetchall()
    finally:
        conn.close()


def history(db):
    rows = sql(db, "SELECT date, meal_name, not_cooking, entries_json FROM plan_history ORDER BY date, id")
    return [(d, name, nc, json.loads(entries)) for d, name, nc, entries in rows]


def raw_slot_in_hidden_meal(db, day, dish_id, leftover_entry=False):
    """A slot row whose meal is not in the setting (left behind by a removal made before M1 feature 4)."""
    sql(db, "INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, 'brunch', 0)", (day,))
    sql(db, "INSERT INTO plan_entries (date, meal_id, position, leftover, recipe_id) VALUES (?, 'brunch', 0, ?, ?)",
        (day, int(leftover_entry), dish_id))


def snapshot(client, db):
    return {
        "plan": get_range(client, start="2026-01-01", end="2027-12-31"),
        "dishes": client.get("/api/recipes").json(),
        "history": history(db),
        "entries": sql(db, "SELECT * FROM plan_entries ORDER BY id"),
        "slots": sql(db, "SELECT * FROM plan_slots ORDER BY date, meal_id"),
    }


# --- Unused dish ----------------------------------------------------------------------------


def test_unused_dish_deletes_as_before(client, db):
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")
    put_slot(client, {"entries": [{"dish": salata}]}, PAST)
    put_slot(client, {"entries": [{"dish": salata}]}, LATER)
    before = get_range(client)

    r = client.delete(f"/api/recipes/{gulyas}")
    assert r.status_code == 204
    assert r.content == b""
    assert client.get(f"/api/recipes/{gulyas}").status_code == 404
    assert [d["title"] for d in client.get("/api/recipes").json()] == ["Saláta"]
    assert get_range(client) == before
    assert history(db) == []
    assert client.delete(f"/api/recipes/{gulyas}").status_code == 404


# --- Blocked: used on an active day ---------------------------------------------------------


def test_dish_used_today_cannot_be_deleted(client, db):
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")
    put_slot(client, {"entries": [{"dish": gulyas, "ingredients": OVERRIDE}, {"dish": salata}]}, TODAY_S)
    put_slot(client, {"entries": [{"dish": gulyas}]}, PAST)
    put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}]}, YESTERDAY, meal="vacsora")
    # The 409 names the dish by its current title.
    client.put(f"/api/recipes/{gulyas}", json={"title": "Gulyásleves", "servings": 4})
    before = snapshot(client, db)

    r = client.delete(f"/api/recipes/{gulyas}")
    assert r.status_code == 409
    assert r.json() == {
        "detail": {
            "code": "dish_in_use",
            "items": [{"id": gulyas, "name": "Gulyásleves", "dates": [TODAY_S]}],
        }
    }
    # Nothing changed: the dish, the plan (past days included) and the history.
    assert snapshot(client, db) == before
    assert client.get(f"/api/recipes/{gulyas}").status_code == 200


def test_in_use_lists_only_active_dates_sorted_without_duplicates(client):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": gulyas}]}, "2027-01-05")
    put_slot(client, {"entries": [{"dish": gulyas}]}, TODAY_S, meal="vacsora")
    put_slot(client, {"entries": [{"dish": gulyas}]}, TODAY_S, meal="reggeli")
    put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}]}, LATER)
    put_slot(client, {"entries": [{"dish": gulyas}]}, YESTERDAY)
    put_slot(client, {"entries": [{"dish": gulyas}]}, PAST)

    r = client.delete(f"/api/recipes/{gulyas}")
    assert r.status_code == 409
    assert r.json()["detail"]["items"] == [
        {"id": gulyas, "name": "Gulyás", "dates": [TODAY_S, LATER, "2027-01-05"]},
    ]


def test_leftovers_entry_on_active_day_blocks(client, db):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}]}, LATER, meal="vacsora")
    put_slot(client, {"entries": [{"dish": gulyas}]}, PAST)
    before = snapshot(client, db)

    r = client.delete(f"/api/recipes/{gulyas}")
    assert r.status_code == 409
    assert r.json()["detail"] == {
        "code": "dish_in_use",
        "items": [{"id": gulyas, "name": "Gulyás", "dates": [LATER]}],
    }
    assert snapshot(client, db) == before


def test_entry_in_hidden_meal_on_active_day_blocks(client, db):
    gulyas = make_dish(client, "Gulyás")
    raw_slot_in_hidden_meal(db, LATER, gulyas)

    r = client.delete(f"/api/recipes/{gulyas}")
    assert r.status_code == 409
    assert r.json()["detail"]["items"] == [{"id": gulyas, "name": "Gulyás", "dates": [LATER]}]
    assert client.get(f"/api/recipes/{gulyas}").status_code == 200


# --- Allowed: used only on past days --------------------------------------------------------


def test_past_only_dish_deleted_history_written_and_plan_cleaned(client, db):
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")
    renamed = [dict(m, name="Vacsi") if m["id"] == "vacsora" else m for m in client.get("/api/settings/meals").json()]
    assert client.put("/api/settings/meals", json=renamed).status_code == 200

    # PAST ebed: the placement and the leftovers entry go; the other placement and order stay.
    put_slot(client, {"entries": [{"dish": gulyas, "servings": 6, "ingredients": OVERRIDE}, {"dish": salata},
                                  {"leftover": True, "dish": gulyas}]}, PAST)
    # PAST vacsora: already has a dish-less leftovers entry, so the dish's leftovers entry merges into it.
    put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}, {"leftover": True}, {"dish": salata}]},
             PAST, meal="vacsora")
    # PAST uzsonna: doesn't use the dish; untouched, no history.
    put_slot(client, {"entries": [{"dish": salata}]}, PAST, meal="uzsonna")
    # YESTERDAY ebed: only the dish; the slot is removed.
    put_slot(client, {"entries": [{"dish": gulyas}]}, YESTERDAY)
    # YESTERDAY reggeli: only a leftovers entry of the dish; it stays as a dish-less leftovers entry.
    put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}]}, YESTERDAY, meal="reggeli")
    # Not cooking and active-day slots that don't use the dish are untouched.
    put_slot(client, {"not_cooking": True}, YESTERDAY, meal="vacsora")
    put_slot(client, {"entries": [{"dish": salata}]}, LATER)
    # History records the title at deletion time.
    client.put(f"/api/recipes/{gulyas}", json={"title": "Gulyásleves", "servings": 4})

    r = client.delete(f"/api/recipes/{gulyas}")
    assert r.status_code == 204

    assert history(db) == [
        (PAST, "Ebéd", 0, [
            {"dish": "Gulyásleves", "leftover": False},
            {"dish": "Gulyásleves", "leftover": True},
        ]),
        (PAST, "Vacsi", 0, [{"dish": "Gulyásleves", "leftover": True}]),
        (YESTERDAY, "Reggeli", 0, [{"dish": "Gulyásleves", "leftover": True}]),
        (YESTERDAY, "Ebéd", 0, [{"dish": "Gulyásleves", "leftover": False}]),
    ]
    expected_plan = [
        slot([placement(salata), leftover()], PAST),
        slot([placement(salata)], PAST, meal="uzsonna"),
        slot([leftover(), placement(salata)], PAST, meal="vacsora"),
        slot([leftover()], YESTERDAY, meal="reggeli"),
        slot([], YESTERDAY, meal="vacsora", not_cooking=True),
        slot([placement(salata)], LATER),
    ]
    assert get_range(client) == expected_plan
    assert get_range(new_client(db)) == expected_plan

    # The dish is gone, and nothing in the database points at it or is left empty.
    assert client.get(f"/api/recipes/{gulyas}").status_code == 404
    assert [d["title"] for d in client.get("/api/recipes").json()] == ["Saláta"]
    assert sql(db, "SELECT COUNT(*) FROM plan_entries WHERE recipe_id = ?", (gulyas,)) == [(0,)]
    assert sql(db, "SELECT COUNT(*) FROM plan_slots WHERE date = ? AND meal_id = 'ebed'", (YESTERDAY,)) == [(0,)]
    assert sql(
        db,
        "SELECT COUNT(*) FROM plan_slots s WHERE s.not_cooking = 0 AND NOT EXISTS"
        " (SELECT 1 FROM plan_entries e WHERE e.date = s.date AND e.meal_id = s.meal_id)",
    ) == [(0,)]

    # The remaining slots can be written back unchanged (no duplicate dish-less leftovers entries).
    for s in expected_plan:
        body = {"not_cooking": s["not_cooking"],
                "entries": [{k: v for k, v in e.items() if v is not None} for e in s["entries"]]}
        assert client.put(f"/api/plan/{s['date']}/{s['meal']}", json=body).status_code == 200


def test_past_slot_in_hidden_meal_recorded_under_meal_id(client, db):
    gulyas = make_dish(client, "Gulyás")
    raw_slot_in_hidden_meal(db, PAST, gulyas)

    assert client.delete(f"/api/recipes/{gulyas}").status_code == 204
    assert history(db) == [(PAST, "brunch", 0, [{"dish": "Gulyás", "leftover": False}])]
    assert sql(db, "SELECT COUNT(*) FROM plan_slots WHERE meal_id = 'brunch'") == [(0,)]
