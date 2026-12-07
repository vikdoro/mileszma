"""Ingredient override on a placement.

See docs/milestones/02-dishes-and-ingredients/02-ingredient-override-in-the-plan-api.md.
"""

import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import EGGS, FLOUR, YOGHURT, FakeGateway

DAY = "2026-12-07"


def new_client(db_path) -> TestClient:
    return TestClient(create_app(str(db_path), FakeGateway()))


@pytest.fixture
def db(tmp_path):
    return tmp_path / "overrides.db"


@pytest.fixture
def client(db):
    return new_client(db)


# --- Helpers --------------------------------------------------------------------------------


def kifli(name, product, amount, unit):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": product.model_dump()}


def home(name, amount=None, unit=None):
    return {"name": name, "amount": amount, "unit": unit, "source": "home", "kifli_product": None}


DISH_INGREDIENTS = [
    kifli("Joghurt", YOGHURT, 200, "g"),
    kifli("Tojás", EGGS, 3, "pcs"),
    home("Só"),
]

# One ingredient left out (Só), one amount changed (Joghurt 200 g -> 300 g),
# one product swapped (Tojás -> Liszt BL55, 500 g).
OVERRIDE = [
    kifli("Joghurt", YOGHURT, 300, "g"),
    kifli("Liszt", FLOUR, 500, "g"),
]


def make_dish(client, title="Tzatziki", servings=4, ingredients=None):
    body = {"title": title, "servings": servings,
            "ingredients": DISH_INGREDIENTS if ingredients is None else ingredients}
    r = client.post("/api/recipes", json=body)
    assert r.status_code == 201
    return r.json()["id"]


def put_slot(client, body, day=DAY, meal="ebed"):
    return client.put(f"/api/plan/{day}/{meal}", json=body)


def get_range(client, start="2026-12-01", end="2026-12-31"):
    r = client.get("/api/plan", params={"start": start, "end": end})
    assert r.status_code == 200
    return r.json()


def placement(dish, servings=None, cook=None, ingredients=None):
    return {"leftover": False, "dish": dish, "servings": servings, "cook": cook, "ingredients": ingredients,
            "ordered": False}


def leftover(dish=None):
    return {"leftover": True, "dish": dish, "servings": None, "cook": None, "ingredients": None, "ordered": False}


def slot(entries, day=DAY, meal="ebed", not_cooking=False):
    return {"date": day, "meal": meal, "not_cooking": not_cooking, "entries": entries}


# --- Round trips ----------------------------------------------------------------------------


def test_override_round_trips_unchanged_and_survives_restart(client, db):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")

    r = put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}, {"dish": salata}]})
    assert r.status_code == 200
    expected = slot([placement(tzatziki, ingredients=OVERRIDE), placement(salata)])
    assert r.json() == expected
    assert get_range(client) == [expected]
    assert get_range(new_client(db)) == [expected]


def test_placement_without_override_returns_null(client):
    tzatziki = make_dish(client)
    r = put_slot(client, {"entries": [{"dish": tzatziki}, {"leftover": True}]})
    assert r.status_code == 200
    assert r.json()["entries"][0]["ingredients"] is None
    assert r.json()["entries"][1]["ingredients"] is None
    assert get_range(client) == [slot([placement(tzatziki), leftover()])]


def test_explicit_null_is_no_override(client):
    tzatziki = make_dish(client)
    r = put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": None}]})
    assert r.status_code == 200
    assert get_range(client) == [slot([placement(tzatziki)])]


def test_null_clears_existing_override(client):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}]})
    r = put_slot(client, {"entries": [{"dish": tzatziki, "servings": 6, "ingredients": None}]})
    assert r.status_code == 200
    assert get_range(client) == [slot([placement(tzatziki, servings=6)])]


def test_omitting_ingredients_clears_existing_override(client):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}]})
    put_slot(client, {"entries": [{"dish": tzatziki}]})
    assert get_range(client) == [slot([placement(tzatziki)])]


def test_empty_override_is_kept_and_distinct_from_null(client, db):
    tzatziki = make_dish(client)
    r = put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": []}]})
    assert r.status_code == 200
    assert r.json()["entries"][0]["ingredients"] == []
    assert get_range(client) == [slot([placement(tzatziki, ingredients=[])])]
    assert get_range(new_client(db)) == [slot([placement(tzatziki, ingredients=[])])]


def test_override_equal_to_dish_list_is_still_stored(client):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": DISH_INGREDIENTS}]})
    assert get_range(client) == [slot([placement(tzatziki, ingredients=DISH_INGREDIENTS)])]


def test_override_is_frozen_when_dish_changes(client):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}]})
    put_slot(client, {"entries": [{"dish": tzatziki}]}, day="2026-12-08")

    r = client.put(f"/api/recipes/{tzatziki}", json={
        "title": "Tzatziki", "servings": 4, "ingredients": [home("Uborka", 1, "pcs")]})
    assert r.status_code == 200

    assert get_range(client) == [
        slot([placement(tzatziki, ingredients=OVERRIDE)]),
        slot([placement(tzatziki)], day="2026-12-08"),
    ]


def test_override_does_not_change_the_dish(client):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}]})
    assert client.get(f"/api/recipes/{tzatziki}").json()["ingredients"] == DISH_INGREDIENTS


def test_override_normalised_like_dish_ingredients(client):
    tzatziki = make_dish(client)
    given = [
        {"name": "  Só  ", "amount": None, "unit": None, "source": "home"},
        {"name": "Joghurt", "amount": 200, "unit": "g", "source": "home", "kifli_product": YOGHURT.model_dump()},
    ]
    r = put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": given}]})
    assert r.status_code == 200
    expected = [home("Só"), home("Joghurt", 200, "g")]
    assert r.json()["entries"][0]["ingredients"] == expected
    assert get_range(client) == [slot([placement(tzatziki, ingredients=expected)])]


def test_override_alongside_other_overrides_and_leftovers(client):
    tzatziki = make_dish(client)
    salata = make_dish(client, "Saláta")
    team = client.get("/api/settings/team").json()
    anna = client.put("/api/settings/team", json=team + [{"name": "Anna"}]).json()[-1]["id"]

    body = {"entries": [
        {"dish": tzatziki, "servings": 6, "cook": anna, "ingredients": OVERRIDE},
        {"leftover": True, "dish": tzatziki},
        {"dish": salata, "servings": 4, "ingredients": []},
    ]}
    r = put_slot(client, body)
    assert r.status_code == 200
    expected = slot([
        placement(tzatziki, servings=6, cook=anna, ingredients=OVERRIDE),
        leftover(tzatziki),
        placement(salata, ingredients=[]),
    ])
    assert r.json() == expected
    assert get_range(client) == [expected]


def test_deleting_the_dish_removes_overridden_placements(client):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}]}, day="2020-01-06")
    assert client.delete(f"/api/recipes/{tzatziki}").status_code == 204
    assert get_range(client, start="2020-01-01", end="2020-01-31") == []


# --- Validation -----------------------------------------------------------------------------


def ing(**over):
    base = {"name": "Joghurt", "amount": 200, "unit": "g", "source": "home", "kifli_product": None}
    base.update(over)
    return base


@pytest.mark.parametrize("bad", [
    ing(source="kifli", kifli_product=None),
    ing(source="kifli", amount=None, unit=None, kifli_product=YOGHURT.model_dump()),
    ing(unit="cup"),
    ing(unit=None),
    ing(amount=None, unit="g"),
    ing(amount=0),
    ing(amount=-1),
    ing(name="  "),
    ing(name="x" * 101),
    ing(source="garden"),
    "Joghurt",
], ids=["kifli-without-product", "kifli-without-amount", "unknown-unit", "amount-without-unit",
        "unit-without-amount", "zero-amount", "negative-amount", "blank-name", "long-name", "bad-source",
        "not-an-object"])
def test_invalid_override_ingredient_rejected(client, bad):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": OVERRIDE}]})
    before = get_range(client)

    r = put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": [home("Só"), bad]}]})
    assert r.status_code == 422
    assert get_range(client) == before


def test_override_not_a_list_rejected(client):
    tzatziki = make_dish(client)
    r = put_slot(client, {"entries": [{"dish": tzatziki, "ingredients": home("Só")}]})
    assert r.status_code == 422
    assert get_range(client) == []


@pytest.mark.parametrize("ingredients", [OVERRIDE, []], ids=["list", "empty-list"])
@pytest.mark.parametrize("dish", [True, False], ids=["with-dish", "no-dish"])
def test_leftovers_entry_with_ingredients_rejected(client, ingredients, dish):
    tzatziki = make_dish(client)
    put_slot(client, {"entries": [{"dish": tzatziki}]})
    before = get_range(client)

    entry = {"leftover": True, "ingredients": ingredients}
    if dish:
        entry["dish"] = tzatziki
    r = put_slot(client, {"entries": [{"dish": tzatziki}, entry]})
    assert r.status_code == 422
    assert get_range(client) == before


def test_leftovers_entry_with_null_ingredients_accepted(client):
    tzatziki = make_dish(client)
    r = put_slot(client, {"entries": [{"leftover": True, "dish": tzatziki, "ingredients": None}]})
    assert r.status_code == 200
    assert get_range(client) == [slot([leftover(tzatziki)])]


# --- Databases from before this feature -----------------------------------------------------

# The milestone 1 schema of the tables involved, before plan entries could carry ingredients.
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
    FOREIGN KEY (date, meal_id) REFERENCES plan_slots(date, meal_id) ON DELETE CASCADE
);
"""


@pytest.fixture
def old_db(tmp_path):
    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    conn.executescript(OLD_SCHEMA)
    conn.execute(
        "INSERT INTO recipes (id, title, servings, steps_json, notes, updated_at, side)"
        " VALUES (1, 'Gulyás', 4, '[]', '', '2026-11-01T10:00:00Z', 'none')")
    conn.execute("INSERT INTO plan_slots (date, meal_id, not_cooking) VALUES (?, 'ebed', 0)", (DAY,))
    conn.executemany(
        "INSERT INTO plan_entries (date, meal_id, position, leftover, recipe_id, servings, cook)"
        " VALUES (?, 'ebed', ?, ?, ?, ?, NULL)",
        [(DAY, 0, 0, 1, 6), (DAY, 1, 1, None, None)])
    conn.commit()
    conn.close()
    return path


def test_old_entries_read_back_with_null_ingredients(old_db):
    client = new_client(old_db)
    assert get_range(client) == [slot([placement(1, servings=6), leftover()])]


def test_old_database_accepts_overrides(old_db):
    client = new_client(old_db)
    r = put_slot(client, {"entries": [{"dish": 1, "ingredients": OVERRIDE}]}, day="2026-12-08")
    assert r.status_code == 200
    expected = [
        slot([placement(1, servings=6), leftover()]),
        slot([placement(1, ingredients=OVERRIDE)], day="2026-12-08"),
    ]
    assert get_range(client) == expected
    assert get_range(new_client(old_db)) == expected
