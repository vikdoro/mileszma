"""Milestone 3 feature 4: leaving ordered placements out of the shopping plan.

Spec: docs/milestones/03-kifli-order/04-leaving-ordered-placements-out-of-the-shopping-plan.md
"""

import datetime as dt

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Ingredient, PlanEntry, PlanSlot, Recipe
from app.planner import selections_from_slots
from tests.fakes import EGGS, FLOUR, YOGHURT, FakeGateway

URL = "/api/shopping/range/plan"
D1, D2, D3 = "2026-12-07", "2026-12-08", "2026-12-09"


@pytest.fixture
def client(tmp_path):
    return TestClient(create_app(str(tmp_path / "range-ordered.db"), FakeGateway()))


# --- Helpers --------------------------------------------------------------------------------


def kifli(name, prod, amount, unit):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


def home(name, amount=None, unit=None):
    return {"name": name, "amount": amount, "unit": unit, "source": "home", "kifli_product": None}


def make_dish(client, title, servings=4, ingredients=()):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "ingredients": list(ingredients)})
    assert r.status_code == 201
    return r.json()["id"]


def placement(dish, servings=None, ingredients=None, ordered=False):
    return {"leftover": False, "dish": dish, "servings": servings, "cook": None, "ingredients": ingredients,
            "ordered": ordered}


def leftover(dish=None):
    return {"leftover": True, "dish": dish, "servings": None, "cook": None, "ingredients": None}


def put_slot(client, day, meal, *entries, not_cooking=False):
    r = client.put(f"/api/plan/{day}/{meal}", json={"not_cooking": not_cooking, "entries": list(entries)})
    assert r.status_code == 200, r.text
    return r.json()


def put_ordered(client, day, meal, *entries):
    """Write the slot, then write it again unchanged with every placement marked ordered (feature 3 rule)."""
    put_slot(client, day, meal, *entries)
    marked = [{**e, "ordered": True} if not e["leftover"] else e for e in entries]
    data = put_slot(client, day, meal, *marked)
    assert all(e["ordered"] for e in data["entries"] if not e["leftover"])
    return data


def range_plan(client, start=D1, end=D3, **extra):
    r = client.post(URL, json={"start": start, "end": end, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def line(data, prod):
    return next(l for l in data["lines"] if l["product_id"] == prod.product_id)


def product_ids(data):
    return [l["product_id"] for l in data["lines"]]


def skipped(dish_id, title, date, meal="ebed"):
    return {"dish_id": dish_id, "title": title, "date": date, "meal": meal}


@pytest.fixture
def tzatziki(client):
    """4 servings: 200 g yoghurt (400 g pack), 2 eggs (10 pcs pack), salt at home."""
    return make_dish(client, "Tzatziki", 4, [kifli("Joghurt", YOGHURT, 200, "g"), kifli("Tojás", EGGS, 2, "pcs"),
                                             home("Só")])


@pytest.fixture
def pogacsa(client):
    """4 servings: 500 g flour (1 kg pack)."""
    return make_dish(client, "Pogácsa", 4, [kifli("Liszt", FLOUR, 500, "g")])


# --- Skipping by default ----------------------------------------------------------------------


def test_ordered_placement_skipped_and_reported(client, tzatziki, pogacsa):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = range_plan(client)
    assert product_ids(data) == [FLOUR.product_id]
    assert data["home_items"] == []
    assert data["total_cost"] == pytest.approx(FLOUR.price)
    assert data["skipped_ordered"] == [skipped(tzatziki, "Tzatziki", D1)]


def test_skipped_ordered_empty_when_nothing_ordered(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    data = range_plan(client)
    assert data["skipped_ordered"] == []
    assert line(data, YOGHURT)["required"] == pytest.approx(200)


def test_same_dish_ordered_on_one_day_shopped_on_another(client, tzatziki):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(tzatziki, servings=8))
    data = range_plan(client)
    y = line(data, YOGHURT)
    assert y["required"] == pytest.approx(400)
    assert [u["date"] for u in y["uses"]] == [D2]
    assert data["skipped_ordered"] == [skipped(tzatziki, "Tzatziki", D1)]


def test_ordered_and_unordered_in_one_slot(client, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", placement(tzatziki), placement(pogacsa))
    put_slot(client, D1, "ebed", placement(tzatziki, ordered=True), placement(pogacsa))
    data = range_plan(client)
    assert product_ids(data) == [FLOUR.product_id]
    assert data["skipped_ordered"] == [skipped(tzatziki, "Tzatziki", D1)]


def test_ordered_placement_with_override_skipped(client, tzatziki):
    put_ordered(client, D1, "ebed", placement(tzatziki, ingredients=[kifli("Liszt", FLOUR, 300, "g")]))
    put_slot(client, D2, "ebed", placement(tzatziki))
    data = range_plan(client)
    assert FLOUR.product_id not in product_ids(data)
    assert line(data, YOGHURT)["required"] == pytest.approx(200)
    assert data["skipped_ordered"] == [skipped(tzatziki, "Tzatziki", D1)]


def test_skipped_list_order_and_count(client, tzatziki, pogacsa):
    put_ordered(client, D2, "reggeli", placement(tzatziki))
    put_ordered(client, D1, "vacsora", placement(tzatziki))
    put_ordered(client, D1, "ebed", placement(pogacsa), placement(tzatziki))
    data = range_plan(client)
    assert data["skipped_ordered"] == [
        skipped(pogacsa, "Pogácsa", D1, "ebed"),
        skipped(tzatziki, "Tzatziki", D1, "ebed"),
        skipped(tzatziki, "Tzatziki", D1, "vacsora"),
        skipped(tzatziki, "Tzatziki", D2, "reggeli"),
    ]
    assert len(data["skipped_ordered"]) == 4


def test_ordered_outside_range_not_reported(client, tzatziki):
    put_ordered(client, "2026-12-06", "ebed", placement(tzatziki))
    put_ordered(client, "2026-12-10", "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(tzatziki))
    data = range_plan(client, D1, D3)
    assert data["skipped_ordered"] == []
    assert [u["date"] for u in line(data, YOGHURT)["uses"]] == [D2]


def test_leftovers_never_reported(client, tzatziki):
    put_ordered(client, D1, "ebed", leftover(tzatziki), placement(tzatziki))
    put_slot(client, D2, "ebed", leftover())
    assert range_plan(client)["skipped_ordered"] == [skipped(tzatziki, "Tzatziki", D1)]


def test_skipped_title_is_current_dish_title(client, tzatziki):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    r = client.put(f"/api/recipes/{tzatziki}", json={
        "title": "Görög tzatziki", "servings": 4, "ingredients": [kifli("Joghurt", YOGHURT, 200, "g")]})
    assert r.status_code == 200
    assert range_plan(client)["skipped_ordered"] == [skipped(tzatziki, "Görög tzatziki", D1)]


def test_placement_changed_after_order_is_shopped_again(client, tzatziki):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D1, "ebed", placement(tzatziki, servings=8, ordered=True))  # servings change clears it
    data = range_plan(client)
    assert data["skipped_ordered"] == []
    assert line(data, YOGHURT)["required"] == pytest.approx(400)


# --- Including ordered placements -------------------------------------------------------------


def test_include_ordered_shops_both(client, tzatziki, pogacsa):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = range_plan(client, include_ordered=True)
    assert product_ids(data) == [EGGS.product_id, FLOUR.product_id, YOGHURT.product_id]  # sorted by name
    assert line(data, YOGHURT)["required"] == pytest.approx(200)
    assert [u["date"] for u in line(data, YOGHURT)["uses"]] == [D1]
    assert line(data, FLOUR)["required"] == pytest.approx(500)
    assert [h["name"] for h in data["home_items"]] == ["Só"]
    assert data["skipped_ordered"] == []


def test_include_ordered_matches_plan_without_any_marker(tmp_path, client, tzatziki, pogacsa):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D1, "vacsora", placement(tzatziki, servings=6))
    put_ordered(client, D2, "ebed", placement(pogacsa, servings=2))
    with_ordered = range_plan(client, include_ordered=True)

    fresh = TestClient(create_app(str(tmp_path / "unmarked.db"), FakeGateway()))
    t = make_dish(fresh, "Tzatziki", 4, [kifli("Joghurt", YOGHURT, 200, "g"), kifli("Tojás", EGGS, 2, "pcs"),
                                         home("Só")])
    p = make_dish(fresh, "Pogácsa", 4, [kifli("Liszt", FLOUR, 500, "g")])
    assert (t, p) == (tzatziki, pogacsa)
    put_slot(fresh, D1, "ebed", placement(t))
    put_slot(fresh, D1, "vacsora", placement(t, servings=6))
    put_slot(fresh, D2, "ebed", placement(p, servings=2))
    assert with_ordered == range_plan(fresh)


@pytest.mark.parametrize("extra", [{}, {"include_ordered": False}])
def test_default_is_to_skip(client, tzatziki, extra):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    data = range_plan(client, **extra)
    assert data["lines"] == []
    assert data["skipped_ordered"] == [skipped(tzatziki, "Tzatziki", D1)]


@pytest.mark.parametrize("bad", [None, "maybe", [], {}])
def test_include_ordered_must_be_boolean(client, bad):
    r = client.post(URL, json={"start": D1, "end": D3, "include_ordered": bad})
    assert r.status_code == 422


# --- Everything ordered -----------------------------------------------------------------------


def test_everything_ordered_gives_empty_plan_with_skipped_list(client, tzatziki, pogacsa):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_ordered(client, D2, "ebed", placement(pogacsa))
    assert range_plan(client) == {
        "lines": [], "home_items": [], "total_cost": 0, "dishes_without_ingredients": [],
        "skipped_ordered": [skipped(tzatziki, "Tzatziki", D1), skipped(pogacsa, "Pogácsa", D2)],
    }


def test_everything_ordered_needs_no_kifli(tmp_path):
    client = TestClient(create_app(str(tmp_path / "off.db"), FakeGateway(connected=False)))
    dish = make_dish(client, "Tzatziki", 4, [kifli("Joghurt", YOGHURT, 200, "g")])
    put_ordered(client, D1, "ebed", placement(dish))
    data = range_plan(client, refresh=True)
    assert data["lines"] == []
    assert data["skipped_ordered"] == [skipped(dish, "Tzatziki", D1)]


# --- Dishes without ingredients ----------------------------------------------------------------


def test_ordered_dish_without_ingredients_not_listed(client):
    empty = make_dish(client, "Rakott krumpli")
    put_ordered(client, D1, "ebed", placement(empty))
    data = range_plan(client)
    assert data["dishes_without_ingredients"] == []
    assert data["skipped_ordered"] == [skipped(empty, "Rakott krumpli", D1)]


def test_dish_without_ingredients_lists_only_unordered_dates(client):
    empty = make_dish(client, "Rakott krumpli")
    put_ordered(client, D1, "ebed", placement(empty))
    put_slot(client, D2, "ebed", placement(empty))
    data = range_plan(client)
    assert data["dishes_without_ingredients"] == [{"dish_id": empty, "title": "Rakott krumpli", "dates": [D2]}]


def test_ordered_empty_override_not_listed(client, tzatziki):
    put_ordered(client, D1, "ebed", placement(tzatziki, ingredients=[]))
    assert range_plan(client)["dishes_without_ingredients"] == []


def test_include_ordered_lists_dish_without_ingredients(client):
    empty = make_dish(client, "Rakott krumpli")
    put_ordered(client, D1, "ebed", placement(empty))
    put_slot(client, D2, "ebed", placement(empty))
    data = range_plan(client, include_ordered=True)
    assert data["dishes_without_ingredients"] == [
        {"dish_id": empty, "title": "Rakott krumpli", "dates": [D1, D2]}]
    assert data["skipped_ordered"] == []


# --- Hand-picked plan unchanged ---------------------------------------------------------------


def test_hand_picked_plan_has_no_skipped_list(client, tzatziki):
    r = client.post("/api/shopping/plan", json={"selections": [{"recipe_id": tzatziki, "servings": 4}]})
    assert r.status_code == 200
    assert "skipped_ordered" not in r.json()


# --- The filter lives in selections_from_slots ----------------------------------------------------


def _dish(id_, title, ingredients=()):
    return Recipe(id=id_, title=title, servings=4, updated_at="2026-12-01T00:00:00Z",
                  ingredients=[Ingredient(**i) for i in ingredients])


def _entry(dish, ordered=False):
    return PlanEntry(leftover=False, dish=dish, servings=None, cook=None, ingredients=None, ordered=ordered)


PURE_DISHES = {1: _dish(1, "Tzatziki", [kifli("Joghurt", YOGHURT, 200, "g")]), 2: _dish(2, "Rakott krumpli")}
PURE_SLOTS = [
    PlanSlot(date=dt.date(2026, 12, 7), meal="ebed", not_cooking=False, entries=[_entry(1, ordered=True), _entry(2)]),
    PlanSlot(date=dt.date(2026, 12, 8), meal="ebed", not_cooking=False, entries=[_entry(1), _entry(2, ordered=True)]),
]


def test_selections_from_slots_skips_ordered_by_default():
    selections, without, skipped_list = selections_from_slots(PURE_SLOTS, PURE_DISHES, ["ebed"])
    assert [(s.recipe_id, s.date) for s in selections] == [(2, dt.date(2026, 12, 7)), (1, dt.date(2026, 12, 8))]
    assert [(w.dish_id, w.dates) for w in without] == [(2, [dt.date(2026, 12, 7)])]
    assert [(s.dish_id, s.title, s.date, s.meal) for s in skipped_list] == [
        (1, "Tzatziki", dt.date(2026, 12, 7), "ebed"), (2, "Rakott krumpli", dt.date(2026, 12, 8), "ebed")]


def test_selections_from_slots_include_ordered():
    selections, without, skipped_list = selections_from_slots(PURE_SLOTS, PURE_DISHES, ["ebed"],
                                                              include_ordered=True)
    assert [(s.recipe_id, s.date) for s in selections] == [
        (1, dt.date(2026, 12, 7)), (2, dt.date(2026, 12, 7)), (1, dt.date(2026, 12, 8)), (2, dt.date(2026, 12, 8))]
    assert [(w.dish_id, w.dates) for w in without] == [(2, [dt.date(2026, 12, 7), dt.date(2026, 12, 8)])]
    assert skipped_list == []
