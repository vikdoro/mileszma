"""Milestone 3 feature 2: shopping plan from a plan range.

Spec: docs/milestones/03-kifli-order/02-shopping-plan-from-a-plan-range.md
"""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import EGGS, FLOUR, YOGHURT, FakeGateway, product

URL = "/api/shopping/range/plan"
D1, D2, D3 = "2026-12-07", "2026-12-08", "2026-12-09"


@pytest.fixture
def gateway():
    return FakeGateway()


@pytest.fixture
def client(tmp_path, gateway):
    return TestClient(create_app(str(tmp_path / "range.db"), gateway))


# --- Helpers --------------------------------------------------------------------------------


def kifli(name, prod, amount, unit):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


def home(name, amount=None, unit=None):
    return {"name": name, "amount": amount, "unit": unit, "source": "home", "kifli_product": None}


def make_dish(client, title, servings=4, ingredients=()):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "ingredients": list(ingredients)})
    assert r.status_code == 201
    return r.json()["id"]


def placement(dish, servings=None, ingredients=None):
    return {"leftover": False, "dish": dish, "servings": servings, "cook": None, "ingredients": ingredients}


def leftover(dish=None):
    return {"leftover": True, "dish": dish, "servings": None, "cook": None, "ingredients": None}


def put_slot(client, day, meal, *entries, not_cooking=False):
    r = client.put(f"/api/plan/{day}/{meal}", json={"not_cooking": not_cooking, "entries": list(entries)})
    assert r.status_code == 200, r.text
    return r.json()


def range_plan(client, start=D1, end=D3, **extra):
    r = client.post(URL, json={"start": start, "end": end, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def line(data, prod):
    return next(l for l in data["lines"] if l["product_id"] == prod.product_id)


EMPTY = {"lines": [], "home_items": [], "total_cost": 0, "dishes_without_ingredients": [], "skipped_ordered": []}


@pytest.fixture
def tzatziki(client):
    """4 servings: 200 g yoghurt (400 g pack), 2 eggs (10 pcs pack), salt at home."""
    return make_dish(client, "Tzatziki", 4, [kifli("Joghurt", YOGHURT, 200, "g"), kifli("Tojás", EGGS, 2, "pcs"),
                                             home("Só")])


# --- Summing placements -----------------------------------------------------------------------


def test_same_dish_two_days_one_servings_override(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(tzatziki, servings=8))
    data = range_plan(client)
    y = line(data, YOGHURT)
    assert y["required"] == pytest.approx(600)
    assert y["packs"] == 2
    assert y["leftover"] == pytest.approx(200)
    assert [(u["recipe_id"], u["date"], u["amount"]) for u in y["uses"]] == [
        (tzatziki, D1, pytest.approx(200)), (tzatziki, D2, pytest.approx(400))]
    e = line(data, EGGS)
    assert e["required"] == pytest.approx(6)
    assert e["packs"] == 1
    assert data["total_cost"] == pytest.approx(2 * YOGHURT.price + EGGS.price)
    assert data["dishes_without_ingredients"] == []


def test_matches_hand_picked_plan_with_same_selections(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "vacsora", placement(tzatziki, servings=6))
    data = range_plan(client)
    r = client.post("/api/shopping/plan", json={"selections": [
        {"recipe_id": tzatziki, "servings": 4, "date": D1},
        {"recipe_id": tzatziki, "servings": 6, "date": D2}]})
    assert r.status_code == 200
    expected = r.json()
    assert data["lines"] == expected["lines"]
    assert data["home_items"] == expected["home_items"]
    assert data["total_cost"] == expected["total_cost"]


def test_home_items_from_placements(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(tzatziki))
    data = range_plan(client)
    assert [(h["name"], h["amount"], h["recipe_titles"]) for h in data["home_items"]] == [("Só", None, ["Tzatziki"])]


# --- What contributes -------------------------------------------------------------------------


def test_not_cooking_and_leftovers_add_nothing(client, tzatziki):
    put_slot(client, D1, "ebed", not_cooking=True)
    put_slot(client, D1, "vacsora", leftover(tzatziki))
    put_slot(client, D2, "ebed", leftover())
    assert range_plan(client) == EMPTY


def test_placement_beside_leftovers_still_counts(client, tzatziki):
    put_slot(client, D1, "ebed", leftover(tzatziki), placement(tzatziki))
    y = line(range_plan(client), YOGHURT)
    assert y["required"] == pytest.approx(200)
    assert len(y["uses"]) == 1


def test_override_replaces_dish_list(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki, servings=8, ingredients=[
        kifli("Liszt", FLOUR, 300, "g"), home("Bors", 1, "g")]))
    data = range_plan(client)
    assert [l["product_id"] for l in data["lines"]] == [FLOUR.product_id]
    f = data["lines"][0]
    assert f["required"] == pytest.approx(600)  # 300 g per 4 servings, 8 servings
    assert [(u["ingredient_name"], u["recipe_title"], u["date"]) for u in f["uses"]] == [("Liszt", "Tzatziki", D1)]
    assert [(h["name"], h["amount"]) for h in data["home_items"]] == [("Bors", pytest.approx(2))]


def test_override_and_plain_placement_sum(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki, ingredients=[kifli("Skyr", YOGHURT, 100, "g")]))
    put_slot(client, D2, "ebed", placement(tzatziki))
    y = line(range_plan(client), YOGHURT)
    assert y["required"] == pytest.approx(300)
    assert [(u["ingredient_name"], u["date"]) for u in y["uses"]] == [("Skyr", D1), ("Joghurt", D2)]


def test_empty_override_adds_nothing(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki, ingredients=[]))
    data = range_plan(client)
    assert data["lines"] == []
    assert data["home_items"] == []
    assert data["total_cost"] == 0


def test_range_bounds_inclusive_outside_ignored(client, tzatziki):
    put_slot(client, "2026-12-06", "ebed", placement(tzatziki))
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D3, "ebed", placement(tzatziki))
    put_slot(client, "2026-12-10", "ebed", placement(tzatziki))
    y = line(range_plan(client, D1, D3), YOGHURT)
    assert [u["date"] for u in y["uses"]] == [D1, D3]


def test_single_day_range(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(tzatziki))
    y = line(range_plan(client, D2, D2), YOGHURT)
    assert [u["date"] for u in y["uses"]] == [D2]


def test_past_range_allowed(client, tzatziki):
    put_slot(client, "2020-03-02", "ebed", placement(tzatziki))
    y = line(range_plan(client, "2020-03-01", "2020-03-05"), YOGHURT)
    assert y["required"] == pytest.approx(200)


def test_uses_ordered_by_date_then_meal_then_position(client, tzatziki):
    other = make_dish(client, "Lepény", 4, [kifli("Joghurt", YOGHURT, 100, "g")])
    put_slot(client, D2, "reggeli", placement(tzatziki, servings=1))
    put_slot(client, D1, "vacsora", placement(tzatziki, servings=2))
    put_slot(client, D1, "ebed", placement(other), placement(tzatziki, servings=3))
    y = line(range_plan(client), YOGHURT)
    assert [(u["date"], u["recipe_title"], u["amount"]) for u in y["uses"]] == [
        (D1, "Lepény", pytest.approx(100)),
        (D1, "Tzatziki", pytest.approx(150)),
        (D1, "Tzatziki", pytest.approx(100)),
        (D2, "Tzatziki", pytest.approx(50)),
    ]


def test_dish_default_servings_read_now(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    r = client.put(f"/api/recipes/{tzatziki}", json={
        "title": "Tzatziki", "servings": 2,
        "ingredients": [kifli("Joghurt", YOGHURT, 100, "g")]})
    assert r.status_code == 200
    # The placement has no servings of its own, so it follows the dish: 2 servings of a 2-serving dish
    # (keeping the old 4 servings would give 200).
    assert line(range_plan(client), YOGHURT)["required"] == pytest.approx(100)


# --- Request options --------------------------------------------------------------------------


def test_pack_overrides_applied(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    data = range_plan(client, pack_overrides={str(YOGHURT.product_id): 3})
    y = line(data, YOGHURT)
    assert y["packs"] == 3
    assert y["cost"] == pytest.approx(3 * YOGHURT.price)


def test_refresh_uses_fresh_prices_for_dish_and_override(tmp_path):
    fresh_yoghurt = product(YOGHURT.product_id, YOGHURT.name, 999, "400 g", (400, "g"), in_stock=False)
    fresh_flour = product(FLOUR.product_id, FLOUR.name, 111, "1 kg", (1000, "g"))
    client = TestClient(create_app(str(tmp_path / "r.db"), FakeGateway(catalog=[fresh_yoghurt, EGGS, fresh_flour])))
    dish = make_dish(client, "Tzatziki", 4, [kifli("Joghurt", YOGHURT, 200, "g")])
    put_slot(client, D1, "ebed", placement(dish))
    put_slot(client, D2, "ebed", placement(dish, ingredients=[kifli("Liszt", FLOUR, 500, "g")]))

    stale = range_plan(client)
    assert line(stale, YOGHURT)["price"] == pytest.approx(YOGHURT.price)
    assert line(stale, FLOUR)["price"] == pytest.approx(FLOUR.price)

    fresh = range_plan(client, refresh=True)
    assert line(fresh, YOGHURT)["price"] == pytest.approx(999)
    assert "unavailable" in line(fresh, YOGHURT)["warnings"]
    assert line(fresh, FLOUR)["price"] == pytest.approx(111)


def test_empty_range_needs_no_kifli(tmp_path):
    client = TestClient(create_app(str(tmp_path / "e.db"), FakeGateway(connected=False)))
    assert range_plan(client, refresh=True) == EMPTY


def test_empty_range(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    assert range_plan(client, "2026-12-20", "2026-12-24") == EMPTY


def test_start_after_end_rejected(client):
    r = client.post(URL, json={"start": D2, "end": D1})
    assert r.status_code == 422
    assert r.json()["detail"] == "bad_range"


@pytest.mark.parametrize("body", [
    {"start": D1},
    {"end": D1},
    {"start": "nope", "end": D1},
])
def test_missing_or_bad_dates_rejected(client, body):
    assert client.post(URL, json=body).status_code == 422


# --- Dishes without ingredients ----------------------------------------------------------------


def test_dish_without_ingredients_listed_once_with_dates(client, tzatziki):
    empty = make_dish(client, "Rakott krumpli")
    put_slot(client, D2, "ebed", placement(empty))
    put_slot(client, D1, "ebed", placement(empty), placement(tzatziki))
    put_slot(client, D1, "vacsora", placement(empty))
    data = range_plan(client)
    assert data["dishes_without_ingredients"] == [{"dish_id": empty, "title": "Rakott krumpli", "dates": [D1, D2]}]
    assert line(data, YOGHURT)["required"] == pytest.approx(200)


def test_dishes_without_ingredients_ordered_by_first_date_then_title(client):
    b = make_dish(client, "Bableves")
    a = make_dish(client, "Almás pite")
    c = make_dish(client, "Cékla")
    put_slot(client, D2, "ebed", placement(a))
    put_slot(client, D1, "vacsora", placement(c))
    put_slot(client, D1, "ebed", placement(b))
    data = range_plan(client)
    assert [(d["title"], d["dates"]) for d in data["dishes_without_ingredients"]] == [
        ("Bableves", [D1]), ("Cékla", [D1]), ("Almás pite", [D2])]
    assert data["lines"] == []


def test_empty_override_listed_non_empty_override_not(client, tzatziki):
    empty = make_dish(client, "Rakott krumpli")
    put_slot(client, D1, "ebed", placement(tzatziki, ingredients=[]))
    put_slot(client, D2, "ebed", placement(empty, ingredients=[kifli("Tojás", EGGS, 4, "pcs")]))
    put_slot(client, D3, "ebed", placement(empty))
    data = range_plan(client)
    assert data["dishes_without_ingredients"] == [
        {"dish_id": tzatziki, "title": "Tzatziki", "dates": [D1]},
        {"dish_id": empty, "title": "Rakott krumpli", "dates": [D3]},
    ]
    assert line(data, EGGS)["required"] == pytest.approx(4)


def test_leftovers_of_dish_without_ingredients_not_listed(client):
    empty = make_dish(client, "Rakott krumpli")
    put_slot(client, D1, "ebed", leftover(empty))
    assert range_plan(client) == EMPTY


def test_dish_without_ingredients_outside_range_not_listed(client):
    empty = make_dish(client, "Rakott krumpli")
    put_slot(client, "2026-12-01", "ebed", placement(empty))
    put_slot(client, D1, "ebed", placement(empty))
    assert range_plan(client)["dishes_without_ingredients"] == [
        {"dish_id": empty, "title": "Rakott krumpli", "dates": [D1]}]


# --- Dates on hand-picked selections ---------------------------------------------------------------


def test_hand_picked_selection_date_copied_to_uses(client, tzatziki):
    r = client.post("/api/shopping/plan", json={"selections": [
        {"recipe_id": tzatziki, "servings": 4, "date": D2},
        {"recipe_id": tzatziki, "servings": 4}]})
    assert r.status_code == 200
    assert [u["date"] for u in line(r.json(), YOGHURT)["uses"]] == [D2, None]
