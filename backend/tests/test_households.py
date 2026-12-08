"""Households: every endpoint reads and writes within the current household only.

Spec: docs/milestones/05-database/03-households.md

Two households share one app instance. The app resolves the current household with a function
passed to `create_app`; here it reads a test header, so client `a` acts as the fixed household
and client `b` as a second one.
"""

import inspect
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.db import create_household
from app.main import FIXED_HOUSEHOLD_ID, create_app, fixed_household
from tests.fakes import EGGS, YOGHURT, FakeGateway
from tests.postgres import FIXED_HOUSEHOLD_ID as FIXED
from tests.postgres import query

TODAY = date(2026, 12, 10)
PAST = "2026-12-01"
TODAY_S = "2026-12-10"
LATER = "2026-12-12"
HEADER = "x-test-household"

DEFAULT_MEALS = [
    {"id": "reggeli", "name": "Reggeli"},
    {"id": "tizorai", "name": "Tízórai"},
    {"id": "ebed", "name": "Ebéd"},
    {"id": "uzsonna", "name": "Uzsonna"},
    {"id": "vacsora", "name": "Vacsora"},
]
DEFAULT_TEAM = [{"id": "me", "name": "Én"}]


def by_header(request) -> int:
    return int(request.headers[HEADER])


@pytest.fixture
def gateway():
    return FakeGateway()


@pytest.fixture
def other(pg_url) -> int:
    return create_household(pg_url)


@pytest.fixture
def app(pg_url, gateway):
    return create_app(pg_url, gateway, today=lambda: TODAY, current_household=by_header)


@pytest.fixture
def a(app):
    return TestClient(app, headers={HEADER: str(FIXED)})


@pytest.fixture
def b(app, other):
    return TestClient(app, headers={HEADER: str(other)})


# --- Helpers --------------------------------------------------------------------------------


def kifli(name, prod, amount, unit):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


def make_dish(client, title, servings=4, ingredients=(), meals=()):
    r = client.post("/api/recipes", json={
        "title": title, "servings": servings, "ingredients": list(ingredients), "meals": list(meals)})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def put_slot(client, entries, day, meal="ebed"):
    r = client.put(f"/api/plan/{day}/{meal}", json={"entries": entries})
    assert r.status_code == 200, r.text
    return r.json()


def get_plan(client, start="2026-11-01", end="2027-01-31"):
    r = client.get("/api/plan", params={"start": start, "end": end})
    assert r.status_code == 200, r.text
    return r.json()


def meals_without(client, *ids):
    return [m for m in client.get("/api/settings/meals").json() if m["id"] not in ids]


@pytest.fixture
def history(pg_url):
    """The plan history rows of one household."""
    def read(household):
        return query(
            pg_url,
            "SELECT date::text, meal_name, entries_json FROM plan_history WHERE household_id = %s ORDER BY date, id",
            (household,),
        )
    return read


def snapshot(client):
    """What a household sees through the API, for "unchanged" checks."""
    dishes = client.get("/api/recipes").json()
    return {
        "dishes": dishes,
        "dish_details": [client.get(f"/api/recipes/{d['id']}").json() for d in dishes],
        "meals": client.get("/api/settings/meals").json(),
        "team": client.get("/api/settings/team").json(),
        "plan": get_plan(client),
    }


# --- The current household ------------------------------------------------------------------


def test_the_fixed_household_is_resolved_in_one_place():
    assert FIXED_HOUSEHOLD_ID == FIXED == 1
    assert inspect.signature(create_app).parameters["current_household"].default is fixed_household
    assert fixed_household(None) == FIXED


def test_create_household_returns_a_new_empty_household(pg_url):
    first, second = create_household(pg_url), create_household(pg_url)
    assert len({FIXED, first, second}) == 3
    assert query(pg_url, "SELECT id FROM households ORDER BY id") == [(FIXED,), (first,), (second,)]
    # Defaults are written on first use, not on creation.
    assert query(pg_url, "SELECT count(*) FROM meals") == [(0,)]
    assert query(pg_url, "SELECT count(*) FROM team") == [(0,)]


def test_the_default_app_works_in_the_fixed_household(pg_url, other):
    (ours,), = query(
        pg_url,
        "INSERT INTO recipes (household_id, title, servings, steps_json, notes, updated_at)"
        " VALUES (%s, 'Gulyás', 4, '[]', '', now()) RETURNING id", (FIXED,))
    query(pg_url,
          "INSERT INTO recipes (household_id, title, servings, steps_json, notes, updated_at)"
          " VALUES (%s, 'Pörkölt', 4, '[]', '', now())", (other,))

    client = TestClient(create_app(pg_url, None))
    assert [d["title"] for d in client.get("/api/recipes").json()] == ["Gulyás"]
    assert client.get(f"/api/recipes/{ours}").status_code == 200
    created = make_dish(client, "Lecsó")
    assert client.get("/api/settings/team").json() == DEFAULT_TEAM

    assert query(pg_url, "SELECT household_id FROM recipes WHERE id = %s", (created,)) == [(FIXED,)]
    assert query(pg_url, "SELECT DISTINCT household_id FROM meals") == [(FIXED,)]
    assert query(pg_url, "SELECT DISTINCT household_id FROM team") == [(FIXED,)]


# --- Defaults and shared ids ----------------------------------------------------------------


def test_a_new_household_starts_with_the_default_meals_and_team(a, b):
    # The fixed household is set up and changed first, by the same app instance.
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert a.put("/api/settings/meals", json=[{"id": "ebed", "name": "Lunch"}]).status_code == 200
    assert a.put("/api/settings/team", json=[{"id": "me", "name": "Viktor"}, {"name": "Anna"}]).status_code == 200

    assert b.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert b.get("/api/settings/team").json() == DEFAULT_TEAM
    assert a.get("/api/settings/meals").json() == [{"id": "ebed", "name": "Lunch"}]
    assert [p["name"] for p in a.get("/api/settings/team").json()] == ["Viktor", "Anna"]


def test_defaults_are_written_when_a_households_first_request_saves_the_plan(a, b, other, pg_url):
    a.get("/api/settings/meals")
    a.get("/api/settings/team")
    dish = make_dish(b, "Pörkölt")
    put_slot(b, [{"dish": dish}], LATER, "vacsora")
    assert query(pg_url, "SELECT household_id, count(*) FROM meals GROUP BY 1 ORDER BY 1") == [(FIXED, 5), (other, 5)]
    assert query(pg_url, "SELECT household_id, count(*) FROM team GROUP BY 1 ORDER BY 1") == [(FIXED, 1), (other, 1)]


def test_two_households_hold_the_same_meal_and_team_ids(a, b, pg_url):
    assert a.get("/api/settings/meals").json() == b.get("/api/settings/meals").json() == DEFAULT_MEALS
    assert a.get("/api/settings/team").json() == b.get("/api/settings/team").json() == DEFAULT_TEAM
    assert query(pg_url, "SELECT count(*) FROM meals WHERE id = 'ebed'") == [(2,)]


# --- Dishes ---------------------------------------------------------------------------------


def test_each_household_lists_only_its_own_dishes(a, b):
    make_dish(a, "Gulyás")
    make_dish(b, "Pörkölt")
    assert [d["title"] for d in a.get("/api/recipes").json()] == ["Gulyás"]
    assert [d["title"] for d in b.get("/api/recipes").json()] == ["Pörkölt"]


def test_another_households_dish_cannot_be_read(a, b):
    theirs = make_dish(b, "Pörkölt")
    r = a.get(f"/api/recipes/{theirs}")
    assert r.status_code == 404
    assert r.json() == {"detail": "recipe_not_found"}


def test_another_households_dish_cannot_be_changed(a, b):
    theirs = make_dish(b, "Pörkölt", meals=["ebed"])
    before = snapshot(b)
    r = a.put(f"/api/recipes/{theirs}", json={"title": "Feltört", "servings": 1, "meals": []})
    assert r.status_code == 404
    assert snapshot(b) == before


def test_another_households_dish_cannot_be_deleted(a, b):
    theirs = make_dish(b, "Pörkölt")
    put_slot(b, [{"dish": theirs}], PAST)
    before = snapshot(b)
    assert a.delete(f"/api/recipes/{theirs}").status_code == 404
    assert snapshot(b) == before


def test_a_dish_cannot_name_a_meal_only_another_household_has(a, b):
    added = b.put("/api/settings/meals", json=[*DEFAULT_MEALS, {"name": "Brunch"}]).json()
    brunch = added[-1]["id"]
    r = a.post("/api/recipes", json={"title": "Gulyás", "servings": 4, "meals": [brunch]})
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_meal"}
    ours = make_dish(a, "Lecsó")
    r = a.put(f"/api/recipes/{ours}", json={"title": "Lecsó", "servings": 4, "meals": [brunch]})
    assert r.status_code == 422


# --- Plan -----------------------------------------------------------------------------------


def test_each_household_sees_only_its_own_plan(a, b):
    ours, theirs = make_dish(a, "Gulyás"), make_dish(b, "Pörkölt")
    put_slot(a, [{"dish": ours}], LATER)
    put_slot(b, [{"dish": theirs}], LATER)
    assert b.put(f"/api/plan/{LATER}/vacsora", json={"not_cooking": True}).status_code == 200
    assert [(s["date"], s["meal"], [e["dish"] for e in s["entries"]]) for s in get_plan(a)] == [
        (LATER, "ebed", [ours])]
    assert [(s["date"], s["meal"], s["not_cooking"]) for s in get_plan(b)] == [
        (LATER, "ebed", False), (LATER, "vacsora", True)]


def test_saving_a_slot_leaves_the_same_slot_of_another_household_alone(a, b):
    ours, theirs = make_dish(a, "Gulyás"), make_dish(b, "Pörkölt")
    put_slot(a, [{"dish": ours}], LATER)
    put_slot(b, [{"dish": theirs, "servings": 6}], LATER)
    before = snapshot(b)
    put_slot(a, [], LATER)  # empties the fixed household's slot
    put_slot(a, [{"dish": ours, "servings": 2}], LATER)
    assert snapshot(b) == before


def test_another_households_dish_cannot_be_placed(a, b):
    ours, theirs = make_dish(a, "Gulyás"), make_dish(b, "Pörkölt")
    put_slot(a, [{"dish": ours}], LATER)
    before_a, before_b = snapshot(a), snapshot(b)
    r = a.put(f"/api/plan/{LATER}/ebed", json={"entries": [{"dish": ours}, {"dish": theirs}]})
    assert r.status_code == 422
    assert r.json() == {"detail": "unknown_dish"}
    r = a.put(f"/api/plan/{LATER}/vacsora", json={"entries": [{"leftover": True, "dish": theirs}]})
    assert r.status_code == 422
    assert (snapshot(a), snapshot(b)) == (before_a, before_b)


def test_a_slot_cannot_use_a_meal_or_cook_only_another_household_has(a, b):
    added = b.put("/api/settings/meals", json=[*DEFAULT_MEALS, {"name": "Brunch"}]).json()
    brunch = added[-1]["id"]
    anna = b.put("/api/settings/team", json=[*DEFAULT_TEAM, {"name": "Anna"}]).json()[-1]["id"]
    ours = make_dish(a, "Gulyás")
    r = a.put(f"/api/plan/{LATER}/{brunch}", json={"entries": [{"dish": ours}]})
    assert (r.status_code, r.json()) == (422, {"detail": "unknown_meal"})
    r = a.put(f"/api/plan/{LATER}/ebed", json={"entries": [{"dish": ours, "cook": anna}]})
    assert (r.status_code, r.json()) == (422, {"detail": "unknown_cook"})
    assert get_plan(a) == []


# --- Settings -------------------------------------------------------------------------------


def test_meals_cannot_keep_an_id_only_another_household_has(a, b):
    added = b.put("/api/settings/meals", json=[*DEFAULT_MEALS, {"name": "Brunch"}]).json()
    r = a.put("/api/settings/meals", json=[*DEFAULT_MEALS, added[-1]])
    assert (r.status_code, r.json()) == (422, {"detail": "unknown_id"})
    assert a.get("/api/settings/meals").json() == DEFAULT_MEALS


def test_team_cannot_keep_an_id_only_another_household_has(a, b):
    anna = b.put("/api/settings/team", json=[*DEFAULT_TEAM, {"name": "Anna"}]).json()[-1]
    r = a.put("/api/settings/team", json=[*DEFAULT_TEAM, anna])
    assert (r.status_code, r.json()) == (422, {"detail": "unknown_id"})
    assert a.get("/api/settings/team").json() == DEFAULT_TEAM


def test_removing_a_meal_is_not_blocked_by_another_households_plan(a, b, other, history):
    theirs = make_dish(b, "Pörkölt", meals=["vacsora", "ebed"])
    put_slot(b, [{"dish": theirs}], LATER, "vacsora")
    put_slot(b, [{"dish": theirs}], PAST, "vacsora")
    before = snapshot(b)

    r = a.put("/api/settings/meals", json=meals_without(a, "vacsora"))
    assert r.status_code == 200, r.text
    assert snapshot(b) == before
    assert history(other) == []
    assert history(FIXED) == []


def test_removing_a_meal_archives_only_its_own_households_past_slots(a, b, other, history):
    ours, theirs = make_dish(a, "Gulyás", meals=["ebed"]), make_dish(b, "Pörkölt", meals=["ebed"])
    put_slot(a, [{"dish": ours}], PAST)
    put_slot(b, [{"dish": theirs}], PAST)
    before = snapshot(b)

    r = a.put("/api/settings/meals", json=meals_without(a, "ebed"))
    assert r.status_code == 200, r.text
    assert history(FIXED) == [(PAST, "Ebéd", [{"dish": "Gulyás", "leftover": False}])]
    assert history(other) == []
    assert snapshot(b) == before
    assert get_plan(a) == []
    assert a.get(f"/api/recipes/{ours}").json()["meals"] == []


def test_removing_a_meal_is_still_blocked_by_its_own_households_plan(a, b):
    ours = make_dish(a, "Gulyás")
    put_slot(a, [{"dish": ours}], LATER, "vacsora")
    r = a.put("/api/settings/meals", json=meals_without(a, "vacsora"))
    assert r.status_code == 409
    assert r.json()["detail"] == {
        "code": "meal_in_use", "items": [{"id": "vacsora", "name": "Vacsora", "dates": [LATER]}]}


def test_removing_a_team_member_leaves_another_household_with_the_same_id_alone(a, b, other, pg_url):
    anna = a.put("/api/settings/team", json=[*DEFAULT_TEAM, {"name": "Anna"}]).json()[-1]["id"]
    b.get("/api/settings/team")
    query(pg_url, "INSERT INTO team (household_id, id, position, name) VALUES (%s, %s, 1, 'Anna')", (other, anna))
    theirs = make_dish(b, "Pörkölt")
    put_slot(b, [{"dish": theirs, "cook": anna}], PAST)
    put_slot(b, [{"dish": theirs, "cook": anna}], LATER)
    before = snapshot(b)

    r = a.put("/api/settings/team", json=DEFAULT_TEAM)
    assert r.status_code == 200, r.text
    assert snapshot(b) == before
    assert [e["cook"] for s in get_plan(b) for e in s["entries"]] == [anna, anna]


def test_removing_a_team_member_is_still_blocked_by_its_own_households_plan(a, b):
    anna = a.put("/api/settings/team", json=[*DEFAULT_TEAM, {"name": "Anna"}]).json()[-1]["id"]
    ours = make_dish(a, "Gulyás")
    put_slot(a, [{"dish": ours, "cook": anna}], LATER)
    r = a.put("/api/settings/team", json=DEFAULT_TEAM)
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "cook_in_use"


# --- Deleting a dish ------------------------------------------------------------------------


def test_deleting_a_dish_leaves_another_households_plan_and_history_alone(a, b, other, history):
    # The other household names the same meal id differently and plans the same slot.
    b.put("/api/settings/meals", json=[{"id": "ebed", "name": "Lunch"}, {"id": "vacsora", "name": "Dinner"}])
    ours, theirs = make_dish(a, "Gulyás"), make_dish(b, "Pörkölt")
    put_slot(a, [{"dish": ours}], PAST)
    put_slot(b, [{"dish": theirs}], PAST)
    put_slot(b, [{"leftover": True}], PAST, "vacsora")
    before = snapshot(b)

    assert a.delete(f"/api/recipes/{ours}").status_code == 204
    assert history(FIXED) == [(PAST, "Ebéd", [{"dish": "Gulyás", "leftover": False}])]
    assert history(other) == []
    assert snapshot(b) == before
    assert get_plan(a) == []


def test_deleting_a_dish_is_still_blocked_by_its_own_households_plan(a, b):
    ours = make_dish(a, "Gulyás")
    put_slot(a, [{"dish": ours}], LATER)
    r = a.delete(f"/api/recipes/{ours}")
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "dish_in_use"


# --- Shopping -------------------------------------------------------------------------------


def test_shopping_plan_cannot_use_another_households_dish(a, b):
    theirs = make_dish(b, "Pörkölt", ingredients=[kifli("Tojás", EGGS, 10, "pcs")])
    r = a.post("/api/shopping/plan", json={"selections": [{"recipe_id": theirs, "servings": 4}]})
    assert r.status_code == 404
    assert b.post("/api/shopping/plan", json={"selections": [{"recipe_id": theirs, "servings": 4}]}).status_code == 200


def test_cart_cannot_use_another_households_dish(a, b, gateway):
    theirs = make_dish(b, "Pörkölt", ingredients=[kifli("Tojás", EGGS, 10, "pcs")])
    r = a.post("/api/shopping/cart", json={"selections": [{"recipe_id": theirs, "servings": 4}]})
    assert r.status_code == 404
    assert gateway.cart_calls == []


def _plan_both(a, b):
    ours = make_dish(a, "Tzatziki", ingredients=[kifli("Joghurt", YOGHURT, 400, "g")])
    theirs = make_dish(b, "Rántotta", ingredients=[kifli("Tojás", EGGS, 10, "pcs")])
    bare = make_dish(b, "Kenyér")
    put_slot(a, [{"dish": ours}], LATER)
    put_slot(b, [{"dish": theirs}, {"dish": bare}], LATER)
    return ours, theirs


def test_range_shopping_plan_uses_only_its_own_households_plan(a, b):
    ours, _ = _plan_both(a, b)
    r = a.post("/api/shopping/range/plan", json={"start": TODAY_S, "end": LATER})
    assert r.status_code == 200, r.text
    body = r.json()
    assert [line["product_id"] for line in body["lines"]] == [YOGHURT.product_id]
    assert {u["recipe_id"] for line in body["lines"] for u in line["uses"]} == {ours}
    assert body["dishes_without_ingredients"] == []


def test_range_cart_orders_and_marks_only_its_own_households_plan(a, b, gateway):
    ours, _ = _plan_both(a, b)
    before = snapshot(b)
    r = a.post("/api/shopping/range/cart", json={"start": TODAY_S, "end": LATER})
    assert r.status_code == 200, r.text
    assert gateway.cart_calls == [[(YOGHURT.product_id, 1)]]
    assert [m["dish_id"] for m in r.json()["marked_ordered"]] == [ours]
    assert [e["ordered"] for s in get_plan(a) for e in s["entries"]] == [True]
    assert snapshot(b) == before
