"""Ordered markers on placements.

See docs/milestones/03-kifli-order/03-ordered-markers-on-placements.md.
"""

import json
import sqlite3
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import EGGS, FLOUR, YOGHURT, FakeGateway

TODAY = date(2026, 12, 10)
DAY = "2026-12-12"
OTHER_DAY = "2026-12-13"
PAST = "2026-12-01"


def new_client(db_path) -> TestClient:
    return TestClient(create_app(str(db_path), FakeGateway(), today=lambda: TODAY))


@pytest.fixture
def db(tmp_path):
    return tmp_path / "ordered.db"


@pytest.fixture
def client(db):
    return new_client(db)


# --- Helpers --------------------------------------------------------------------------------


def kifli(name, product, amount, unit):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": product.model_dump()}


def home(name, amount=None, unit=None):
    return {"name": name, "amount": amount, "unit": unit, "source": "home", "kifli_product": None}


DISH_INGREDIENTS = [kifli("Joghurt", YOGHURT, 200, "g"), kifli("Tojás", EGGS, 3, "pcs"), home("Só")]
OVERRIDE = [kifli("Joghurt", YOGHURT, 300, "g"), kifli("Liszt", FLOUR, 500, "g")]
OTHER_OVERRIDE = [kifli("Joghurt", YOGHURT, 400, "g"), kifli("Liszt", FLOUR, 500, "g")]


def make_dish(client, title="Tzatziki", servings=4):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "ingredients": DISH_INGREDIENTS})
    assert r.status_code == 201
    return r.json()["id"]


def add_cook(client, name):
    team = client.get("/api/settings/team").json()
    r = client.put("/api/settings/team", json=[*team, {"name": name}])
    assert r.status_code == 200
    return r.json()[-1]["id"]


def put_slot(client, body, day=DAY, meal="ebed"):
    return client.put(f"/api/plan/{day}/{meal}", json=body)


def put_ok(client, body, day=DAY, meal="ebed"):
    r = put_slot(client, body, day, meal)
    assert r.status_code == 200, r.text
    return r.json()


def get_range(client, start="2026-11-01", end="2027-01-31"):
    r = client.get("/api/plan", params={"start": start, "end": end})
    assert r.status_code == 200
    return r.json()


def placement(dish, servings=None, cook=None, ingredients=None, ordered=False):
    return {"leftover": False, "dish": dish, "servings": servings, "cook": cook, "ingredients": ingredients,
            "ordered": ordered}


def leftover(dish=None):
    return {"leftover": True, "dish": dish, "servings": None, "cook": None, "ingredients": None, "ordered": False}


def slot(entries, day=DAY, meal="ebed", not_cooking=False):
    return {"date": day, "meal": meal, "not_cooking": not_cooking, "entries": entries}


def ordered_flags(client, day=DAY, meal="ebed"):
    """{dish: ordered} for the placements of one slot, read back through GET."""
    for s in get_range(client):
        if s["date"] == day and s["meal"] == meal:
            return {e["dish"]: e["ordered"] for e in s["entries"] if not e["leftover"]}
    return {}


def mark_ordered(client, entries, day=DAY, meal="ebed"):
    """Write the placements, then save them again unchanged with ordered: true (the PUT way to mark)."""
    put_ok(client, {"entries": entries}, day, meal)
    marked = [e if e.get("leftover") else {**e, "ordered": True} for e in entries]
    return put_ok(client, {"entries": marked}, day, meal)


def sql(db, query, params=()):
    conn = sqlite3.connect(db)
    try:
        with conn:
            return conn.execute(query, params).fetchall()
    finally:
        conn.close()


# --- Reading and keeping the flag -----------------------------------------------------------


def test_new_placement_is_not_ordered(client):
    tzatziki = make_dish(client)
    assert put_ok(client, {"entries": [{"dish": tzatziki}]}) == slot([placement(tzatziki)])
    assert get_range(client) == [slot([placement(tzatziki)])]


def test_ordered_true_on_an_existing_placement_reads_back_and_survives_restart(client, db):
    tzatziki = make_dish(client)
    put_ok(client, {"entries": [{"dish": tzatziki}]})
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True)])
    assert get_range(client) == [slot([placement(tzatziki, ordered=True)])]
    assert get_range(new_client(db)) == [slot([placement(tzatziki, ordered=True)])]


def test_saving_the_slot_again_with_the_flag_keeps_it(client):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki, "servings": 6, "ingredients": OVERRIDE}])
    for _ in range(2):
        r = put_ok(client, {"entries": [placement(tzatziki, servings=6, ingredients=OVERRIDE, ordered=True)]})
        assert r == slot([placement(tzatziki, servings=6, ingredients=OVERRIDE, ordered=True)])
    assert ordered_flags(client) == {tzatziki: True}


@pytest.mark.parametrize("flag", [{}, {"ordered": False}])
def test_sending_false_or_omitting_the_flag_clears_it(client, flag):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, **flag}]})
    assert r == slot([placement(tzatziki)])
    assert ordered_flags(client) == {tzatziki: False}


def test_a_brand_new_placement_sent_as_ordered_is_stored_not_ordered(client):
    tzatziki = make_dish(client)
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}]})
    assert r == slot([placement(tzatziki)])
    assert ordered_flags(client) == {tzatziki: False}


def test_a_dish_added_to_an_ordered_slot_starts_not_ordered(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}, {"dish": salata, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True), placement(salata)])
    assert ordered_flags(client) == {tzatziki: True, salata: False}


# --- What clears it -------------------------------------------------------------------------


def test_changing_the_dish_clears_it(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": salata, "ordered": True}]})
    assert r == slot([placement(salata)])


def test_removing_and_adding_the_dish_again_does_not_bring_it_back(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    mark_ordered(client, [{"dish": tzatziki}])
    put_ok(client, {"entries": [{"dish": salata}]})
    r = put_ok(client, {"entries": [{"dish": salata}, {"dish": tzatziki, "ordered": True}]})
    assert r == slot([placement(salata), placement(tzatziki)])


def test_marking_the_slot_not_cooking_drops_it(client):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki}])
    put_ok(client, {"not_cooking": True})
    assert put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}]}) == slot([placement(tzatziki)])


@pytest.mark.parametrize("before, after", [(None, 6), (6, None), (6, 8), (6, 2)])
def test_changing_servings_clears_it(client, before, after):
    tzatziki = make_dish(client, servings=4)
    mark_ordered(client, [{"dish": tzatziki, "servings": before}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "servings": after, "ordered": True}]})
    assert r == slot([placement(tzatziki, servings=after)])


def test_sending_the_default_servings_is_no_change(client):
    tzatziki = make_dish(client, servings=4)
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "servings": 4, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True)])


@pytest.mark.parametrize("before, after", [
    (None, OVERRIDE), (OVERRIDE, None), (OVERRIDE, OTHER_OVERRIDE), (OVERRIDE, list(reversed(OVERRIDE))),
    ([], None), (None, []), (OVERRIDE, []),
], ids=["add", "reset", "amount", "order", "empty-to-null", "null-to-empty", "to-empty"])
def test_changing_the_ingredient_override_clears_it(client, before, after):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki, "ingredients": before}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ingredients": after, "ordered": True}]})
    assert r == slot([placement(tzatziki, ingredients=after)])


def test_an_override_equal_after_normalisation_is_no_change(client):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki, "ingredients": [home("Só"), kifli("Joghurt", YOGHURT, 300, "g")]}])
    sent = [{**home("  Só "), "kifli_product": FLOUR.model_dump()}, kifli("Joghurt", YOGHURT, 300, "g")]
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ingredients": sent, "ordered": True}]})
    expected = [home("Só"), kifli("Joghurt", YOGHURT, 300, "g")]
    assert r == slot([placement(tzatziki, ingredients=expected, ordered=True)])


def test_each_placement_is_judged_on_its_own(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    mark_ordered(client, [{"dish": tzatziki}, {"dish": salata}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True},
                                    {"dish": salata, "servings": 2, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True), placement(salata, servings=2)])


# --- What keeps it --------------------------------------------------------------------------


def test_changing_only_the_cook_keeps_it(client):
    tzatziki = make_dish(client)
    anna = add_cook(client, "Anna")
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "cook": anna, "ordered": True}]})
    assert r == slot([placement(tzatziki, cook=anna, ordered=True)])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "cook": None, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True)])


def test_reordering_the_slot_keeps_it(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    gulyas = make_dish(client, "Gulyás")
    mark_ordered(client, [{"dish": tzatziki}, {"dish": salata}])
    put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}, {"dish": salata, "ordered": True},
                                {"dish": gulyas}]})
    r = put_ok(client, {"entries": [{"dish": gulyas}, {"dish": salata, "ordered": True},
                                    {"dish": tzatziki, "ordered": True}]})
    assert r == slot([placement(gulyas), placement(salata, ordered=True), placement(tzatziki, ordered=True)])


def test_removing_another_entry_keeps_it(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    mark_ordered(client, [{"dish": tzatziki}, {"dish": salata}, {"leftover": True}])
    r = put_ok(client, {"entries": [{"dish": salata, "ordered": True}]})
    assert r == slot([placement(salata, ordered=True)])


def test_adding_a_leftovers_entry_keeps_it(client):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}, {"leftover": True, "dish": tzatziki}]})
    assert r == slot([placement(tzatziki, ordered=True), leftover(tzatziki)])


def test_editing_the_dish_keeps_it(client):
    tzatziki = make_dish(client, servings=4)
    mark_ordered(client, [{"dish": tzatziki}])
    r = client.put(f"/api/recipes/{tzatziki}", json={"title": "Tzatziki 2", "servings": 6, "ingredients": []})
    assert r.status_code == 200
    assert ordered_flags(client) == {tzatziki: True}
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True)])


def test_a_servings_override_that_became_the_dish_default_is_no_change(client):
    tzatziki = make_dish(client, servings=4)
    mark_ordered(client, [{"dish": tzatziki, "servings": 6}])
    r = client.put(f"/api/recipes/{tzatziki}", json={"title": "Tzatziki", "servings": 6})
    assert r.status_code == 200
    r = put_ok(client, {"entries": [{"dish": tzatziki, "servings": 6, "ordered": True}]})
    assert r == slot([placement(tzatziki, ordered=True)])


def test_the_same_dish_in_another_slot_is_separate(client):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}]}, day=OTHER_DAY)
    assert r == slot([placement(tzatziki)], day=OTHER_DAY)
    r = put_ok(client, {"entries": [{"dish": tzatziki, "ordered": True}]}, meal="vacsora")
    assert r == slot([placement(tzatziki)], meal="vacsora")
    assert ordered_flags(client) == {tzatziki: True}


def test_a_rejected_put_leaves_the_flags_unchanged(client):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki}])
    r = put_slot(client, {"entries": [{"dish": tzatziki, "servings": 6, "cook": "nobody", "ordered": True}]})
    assert r.status_code == 422
    assert get_range(client) == [slot([placement(tzatziki, ordered=True)])]


# --- Leftovers and validation ---------------------------------------------------------------


def test_leftovers_entries_read_back_not_ordered(client):
    tzatziki = make_dish(client)
    r = put_ok(client, {"entries": [{"leftover": True}, {"leftover": True, "dish": tzatziki, "ordered": False}]})
    assert r == slot([leftover(), leftover(tzatziki)])


@pytest.mark.parametrize("dish", [None, "tzatziki"])
def test_leftovers_entry_sent_as_ordered_is_rejected(client, dish):
    tzatziki = make_dish(client)
    mark_ordered(client, [{"dish": tzatziki}])
    body_dish = tzatziki if dish else None
    r = put_slot(client, {"entries": [{"dish": tzatziki, "ordered": True},
                                      {"leftover": True, "dish": body_dish, "ordered": True}]})
    assert r.status_code == 422
    assert get_range(client) == [slot([placement(tzatziki, ordered=True)])]


@pytest.mark.parametrize("bad", [None, [True], {"value": True}, "maybe"])
def test_ordered_must_be_a_boolean(client, bad):
    tzatziki = make_dish(client)
    r = put_slot(client, {"entries": [{"dish": tzatziki, "ordered": bad}]})
    assert r.status_code == 422


# --- Effects elsewhere ----------------------------------------------------------------------


def test_deleting_a_dish_with_an_ordered_past_placement_keeps_history_unchanged(client, db):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    mark_ordered(client, [{"dish": tzatziki}, {"dish": salata}], day=PAST)
    assert client.delete(f"/api/recipes/{tzatziki}").status_code == 204
    rows = sql(db, "SELECT date, meal_name, not_cooking, entries_json FROM plan_history")
    assert [(d, m, nc, json.loads(e)) for d, m, nc, e in rows] == [
        (PAST, "Ebéd", 0, [{"dish": "Tzatziki", "leftover": False}])]
    assert get_range(client) == [slot([placement(salata, ordered=True)], day=PAST)]


def test_removing_the_cook_of_an_ordered_past_placement_keeps_it(client):
    tzatziki = make_dish(client)
    anna = add_cook(client, "Anna")
    mark_ordered(client, [{"dish": tzatziki, "cook": anna}], day=PAST)
    assert client.put("/api/settings/team", json=[{"id": "me", "name": "Én"}]).status_code == 200
    assert get_range(client) == [slot([placement(tzatziki, ordered=True)], day=PAST)]


# --- Databases from before this feature -----------------------------------------------------

# The milestone 2 schema of plan_entries (with ingredients_json, without ordered).
M2_SCHEMA = """
CREATE TABLE recipes (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    servings INTEGER NOT NULL,
    steps_json TEXT NOT NULL,
    notes TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    side TEXT NOT NULL DEFAULT 'none'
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
    FOREIGN KEY (date, meal_id) REFERENCES plan_slots(date, meal_id) ON DELETE CASCADE
);
"""


@pytest.fixture
def old_db(tmp_path):
    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    conn.executescript(M2_SCHEMA)
    conn.execute(
        "INSERT INTO recipes (id, title, servings, steps_json, notes, updated_at, side)"
        " VALUES (1, 'Gulyás', 4, '[]', '', '2026-11-01T10:00:00Z', 'none')")
    conn.execute("INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, 'ebed', 0)", (DAY,))
    conn.executemany(
        "INSERT INTO plan_entries (date, meal_id, position, leftover, recipe_id, servings, cook, ingredients_json)"
        " VALUES (?, 'ebed', ?, ?, ?, ?, NULL, ?)",
        [(DAY, 0, 0, 1, 6, json.dumps([home("Só")])), (DAY, 1, 1, None, None, None)])
    conn.commit()
    conn.close()
    return path


def test_old_entries_read_back_not_ordered(old_db):
    client = new_client(old_db)
    assert get_range(client) == [slot([placement(1, servings=6, ingredients=[home("Só")]), leftover()])]


def test_old_database_accepts_and_keeps_the_flag(old_db):
    client = new_client(old_db)
    r = put_ok(client, {"entries": [placement(1, servings=6, ingredients=[home("Só")], ordered=True), leftover()]})
    expected = [slot([placement(1, servings=6, ingredients=[home("Só")], ordered=True), leftover()])]
    assert [r] == expected
    assert get_range(new_client(old_db)) == expected
