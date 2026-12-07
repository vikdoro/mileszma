"""Meal plan API. See docs/milestones/01-meal-planner/03-meal-plan-api.md and
docs/milestones/02-dishes-and-ingredients/02-ingredient-override-in-the-plan-api.md (`ingredients` key)."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import FakeGateway

DAY = "2026-12-07"


def new_client(db_path) -> TestClient:
    return TestClient(create_app(str(db_path), FakeGateway()))


@pytest.fixture
def db(tmp_path):
    return tmp_path / "plan.db"


@pytest.fixture
def client(db):
    return new_client(db)


def make_dish(client, title, servings=4):
    r = client.post("/api/recipes", json={"title": title, "servings": servings})
    assert r.status_code == 201
    return r.json()["id"]


def add_cook(client, name="Anna"):
    team = client.get("/api/settings/team").json()
    r = client.put("/api/settings/team", json=team + [{"name": name}])
    assert r.status_code == 200
    return r.json()[-1]["id"]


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


def test_two_placements_with_overrides_round_trip_and_survive_restart(client, db):
    gulyas = make_dish(client, "Gulyás", servings=4)
    salata = make_dish(client, "Saláta", servings=2)
    anna = add_cook(client)

    r = put_slot(client, {"entries": [{"dish": gulyas, "servings": 6}, {"dish": salata, "cook": anna}]})
    assert r.status_code == 200
    expected = slot([placement(gulyas, servings=6), placement(salata, cook=anna)])
    assert r.json() == expected
    assert get_range(client) == [expected]
    assert get_range(new_client(db)) == [expected]


def test_leftovers_entries(client):
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")

    r = put_slot(client, {"entries": [{"leftover": True}]}, meal="reggeli")
    assert r.json() == slot([leftover()], meal="reggeli")
    r = put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}, {"dish": salata}]})
    assert r.json() == slot([leftover(gulyas), placement(salata)])
    r = put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}, {"dish": gulyas}]}, meal="vacsora")
    assert r.status_code == 200
    assert r.json() == slot([leftover(gulyas), placement(gulyas)], meal="vacsora")

    assert get_range(client) == [
        slot([leftover()], meal="reggeli"),
        slot([leftover(gulyas), placement(salata)]),
        slot([leftover(gulyas), placement(gulyas)], meal="vacsora"),
    ]


def test_not_cooking_round_trip_and_back_to_entries(client):
    gulyas = make_dish(client, "Gulyás")
    r = put_slot(client, {"not_cooking": True})
    assert r.status_code == 200
    assert r.json() == slot([], not_cooking=True)
    assert get_range(client) == [slot([], not_cooking=True)]

    r = put_slot(client, {"entries": [{"dish": gulyas}]})
    assert r.json() == slot([placement(gulyas)])
    assert get_range(client) == [slot([placement(gulyas)])]


def test_put_replaces_slot_and_keeps_entry_order(client):
    a = make_dish(client, "A")
    b = make_dish(client, "B")
    c = make_dish(client, "C")
    put_slot(client, {"entries": [{"dish": a}, {"dish": b}]})
    r = put_slot(client, {"entries": [{"dish": c}, {"leftover": True}, {"dish": a}]})
    expected = slot([placement(c), leftover(), placement(a)])
    assert r.json() == expected
    assert get_range(client) == [expected]


# --- Normalisation --------------------------------------------------------------------------


def test_default_servings_and_main_cook_are_not_stored(client, db):
    gulyas = make_dish(client, "Gulyás", servings=4)
    add_cook(client)
    r = put_slot(client, {"entries": [{"dish": gulyas, "servings": 4, "cook": "me"}]})
    assert r.status_code == 200
    assert r.json() == slot([placement(gulyas)])
    assert get_range(new_client(db)) == [slot([placement(gulyas)])]


def test_null_servings_follows_later_dish_default(client):
    gulyas = make_dish(client, "Gulyás", servings=4)
    put_slot(client, {"entries": [{"dish": gulyas, "servings": 4}]})
    client.put(f"/api/recipes/{gulyas}", json={"title": "Gulyás", "servings": 6})
    assert get_range(client) == [slot([placement(gulyas)])]


def test_main_user_is_first_team_member(client):
    gulyas = make_dish(client, "Gulyás")
    anna = add_cook(client)
    # Make Anna the main user: she now normalises to null and "me" is stored.
    client.put("/api/settings/team", json=[{"id": anna, "name": "Anna"}, {"id": "me", "name": "Én"}])
    r = put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]})
    assert r.json() == slot([placement(gulyas)])
    r = put_slot(client, {"entries": [{"dish": gulyas, "cook": "me"}]})
    assert r.json() == slot([placement(gulyas, cook="me")])


# --- Removing a slot ------------------------------------------------------------------------


@pytest.mark.parametrize("body", [{}, {"not_cooking": False, "entries": []}])
def test_empty_slot_is_removed(client, body):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": gulyas}]})
    r = put_slot(client, body)
    assert r.status_code == 200
    assert r.json() == slot([])
    assert get_range(client) == []


def test_removing_missing_slot_is_ok(client):
    r = put_slot(client, {})
    assert r.status_code == 200
    assert r.json() == slot([])
    assert get_range(client) == []


# --- Range ----------------------------------------------------------------------------------


def test_range_bounds_inclusive_and_ordered_by_date_then_meal(client):
    d = make_dish(client, "Gulyás")
    for day, meal in [("2026-12-08", "reggeli"), ("2026-12-06", "vacsora"), ("2026-12-06", "reggeli"),
                      ("2026-12-05", "ebed"), ("2026-12-09", "ebed"), ("2026-12-07", "tizorai")]:
        assert put_slot(client, {"entries": [{"dish": d}]}, day=day, meal=meal).status_code == 200

    got = get_range(client, "2026-12-06", "2026-12-08")
    assert [(s["date"], s["meal"]) for s in got] == [
        ("2026-12-06", "reggeli"), ("2026-12-06", "vacsora"), ("2026-12-07", "tizorai"), ("2026-12-08", "reggeli"),
    ]
    assert [(s["date"], s["meal"]) for s in get_range(client, "2026-12-09", "2026-12-09")] == [("2026-12-09", "ebed")]
    assert get_range(client, "2026-12-10", "2026-12-20") == []


def test_range_follows_meal_setting_order(client):
    d = make_dish(client, "Gulyás")
    for meal in ["reggeli", "ebed", "vacsora"]:
        put_slot(client, {"entries": [{"dish": d}]}, meal=meal)
    meals = client.get("/api/settings/meals").json()
    client.put("/api/settings/meals", json=list(reversed(meals)))
    assert [s["meal"] for s in get_range(client)] == ["vacsora", "ebed", "reggeli"]


def test_removed_meal_hides_its_slots(client):
    d = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": d}]}, day="2020-01-06", meal="reggeli")
    put_slot(client, {"entries": [{"dish": d}]}, day="2020-01-06", meal="ebed")
    meals = [m for m in client.get("/api/settings/meals").json() if m["id"] != "reggeli"]
    client.put("/api/settings/meals", json=meals)
    assert [s["meal"] for s in get_range(client, "2020-01-01", "2020-01-31")] == ["ebed"]
    r = put_slot(client, {"entries": [{"dish": d}]}, meal="reggeli")
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_meal"}


def test_new_meal_accepted(client):
    d = make_dish(client, "Gulyás")
    meals = client.get("/api/settings/meals").json()
    saved = client.put("/api/settings/meals", json=meals + [{"name": "Éjféli nasi"}]).json()
    new_id = saved[-1]["id"]
    r = put_slot(client, {"entries": [{"dish": d}]}, meal=new_id)
    assert r.status_code == 200
    assert get_range(client) == [slot([placement(d)], meal=new_id)]


# --- Deleting a dish ------------------------------------------------------------------------


def test_deleting_dish_used_in_the_past_removes_its_entries(client):
    # Past dates with the real clock; active-day use is blocked (M2 feature 3, test_dish_deletion_api.py).
    gulyas = make_dish(client, "Gulyás")
    salata = make_dish(client, "Saláta")
    put_slot(client, {"entries": [{"dish": gulyas}, {"dish": salata}]}, day="2020-01-06")
    put_slot(client, {"entries": [{"leftover": True, "dish": gulyas}]}, day="2020-01-06", meal="vacsora")
    put_slot(client, {"entries": [{"dish": gulyas}]}, day="2020-01-07")

    assert client.delete(f"/api/recipes/{gulyas}").status_code == 204
    assert get_range(client, start="2020-01-01", end="2020-01-31") == [
        slot([placement(salata)], day="2020-01-06"),
        slot([leftover()], day="2020-01-06", meal="vacsora"),
    ]


# --- Validation -----------------------------------------------------------------------------


def assert_unchanged(client, expected):
    assert get_range(client) == expected


@pytest.fixture
def seeded(client):
    gulyas = make_dish(client, "Gulyás")
    put_slot(client, {"entries": [{"dish": gulyas}]})
    return gulyas, [slot([placement(gulyas)])]


@pytest.mark.parametrize("make_body,detail", [
    (lambda g: {"entries": [{"dish": 9999}]}, "unknown_dish"),
    (lambda g: {"entries": [{"leftover": True, "dish": 9999}]}, "unknown_dish"),
    (lambda g: {"entries": [{"dish": g, "cook": "p_nobody"}]}, "unknown_cook"),
    (lambda g: {"entries": [{"dish": g}, {"dish": g, "servings": 2}]}, "duplicate_entry"),
    (lambda g: {"entries": [{"leftover": True}, {"leftover": True}]}, "duplicate_entry"),
    (lambda g: {"entries": [{"leftover": True, "dish": g}, {"leftover": True, "dish": g}]}, "duplicate_entry"),
])
def test_reference_errors(client, seeded, make_body, detail):
    gulyas, before = seeded
    r = put_slot(client, make_body(gulyas))
    assert r.status_code == 422
    assert r.json() == {"detail": detail}
    assert_unchanged(client, before)


def test_unknown_meal(client, seeded):
    gulyas, before = seeded
    r = put_slot(client, {"entries": [{"dish": gulyas}]}, meal="brunch")
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_meal"}
    assert_unchanged(client, before)


def test_removed_cook_rejected(client, seeded):
    gulyas, _ = seeded
    anna = add_cook(client)
    client.put("/api/settings/team", json=[{"id": "me", "name": "Én"}])
    r = put_slot(client, {"entries": [{"dish": gulyas, "cook": anna}]})
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_cook"}


@pytest.mark.parametrize("make_body", [
    lambda g: {"entries": [{"servings": 2}]},                          # placement without dish
    lambda g: {"entries": [{"leftover": False, "dish": None}]},
    lambda g: {"entries": [{"leftover": True, "servings": 2}]},        # leftovers with overrides
    lambda g: {"entries": [{"leftover": True, "dish": g, "cook": "me"}]},
    lambda g: {"not_cooking": True, "entries": [{"dish": g}]},
    lambda g: {"entries": [{"dish": g, "servings": 0}]},
    lambda g: {"entries": [{"dish": g, "servings": "sok"}]},
    lambda g: {"entries": [{"dish": "gulyas"}]},
    lambda g: {"entries": {"dish": g}},
    lambda g: [{"dish": g}],
])
def test_shape_errors(client, seeded, make_body):
    gulyas, before = seeded
    r = put_slot(client, make_body(gulyas))
    assert r.status_code == 422
    assert_unchanged(client, before)


@pytest.mark.parametrize("day", ["2026-13-01", "holnap", "2026-02-30"])
def test_invalid_path_date(client, seeded, day):
    gulyas, before = seeded
    r = put_slot(client, {"entries": [{"dish": gulyas}]}, day=day)
    assert r.status_code == 422
    assert_unchanged(client, before)


@pytest.mark.parametrize("params", [
    {},
    {"start": "2026-12-01"},
    {"end": "2026-12-31"},
    {"start": "holnap", "end": "2026-12-31"},
    {"start": "2026-12-01", "end": "2026-12-32"},
])
def test_invalid_range_params(client, params):
    r = client.get("/api/plan", params=params)
    assert r.status_code == 422


def test_start_after_end(client):
    r = client.get("/api/plan", params={"start": "2026-12-08", "end": "2026-12-07"})
    assert r.status_code == 422
    assert r.json() == {"detail": "bad_range"}
