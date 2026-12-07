"""Milestone 3 feature 1: a shopping selection may carry its own ingredient list.

Spec: docs/milestones/03-kifli-order/01-ingredient-overrides-in-the-shopping-maths.md
"""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Ingredient, Recipe, ShoppingRequest, ShoppingSelection
from app.planner import plan_shopping
from tests.fakes import EGGS, YOGHURT, FakeGateway, product


# --- Planner (pure) --------------------------------------------------------------------------

def kifli(name, amount, unit, prod):
    return Ingredient(name=name, amount=amount, unit=unit, source="kifli", kifli_product=prod)


def home(name, amount=None, unit=None):
    return Ingredient(name=name, amount=amount, unit=unit, source="home")


TZATZIKI = Recipe(id=1, title="Tzatziki", servings=4, updated_at="2026-11-15T00:00:00Z",
                  ingredients=[kifli("Greek yoghurt", 200, "g", YOGHURT), home("Salt")])
RECIPES = {1: TZATZIKI}


def plan(*selections, recipes=RECIPES):
    """selections: (recipe_id, servings) or (recipe_id, servings, ingredients)."""
    sels = [ShoppingSelection(recipe_id=s[0], servings=s[1], ingredients=s[2] if len(s) > 2 else None)
            for s in selections]
    return plan_shopping(recipes, ShoppingRequest(selections=sels))


def line(p, product_id):
    return next(l for l in p.lines if l.product_id == product_id)


def test_override_replaces_dish_list():
    p = plan((1, 4, [kifli("Skyr", 100, "g", YOGHURT), home("Garlic", 2, "pcs")]))
    y = line(p, YOGHURT.product_id)
    assert y.required == pytest.approx(100)
    assert y.packs == 1
    assert y.leftover == pytest.approx(300)
    assert [(u.recipe_id, u.recipe_title, u.ingredient_name) for u in y.uses] == [(1, "Tzatziki", "Skyr")]
    assert [h.name for h in p.home_items] == ["Garlic"]
    assert p.home_items[0].amount == pytest.approx(2)
    assert p.home_items[0].recipe_titles == ["Tzatziki"]


def test_override_scaled_against_dish_default_servings():
    p = plan((1, 8, [kifli("Skyr", 300, "g", YOGHURT), home("Garlic", 2, "pcs")]))  # 8 / 4 = 2x
    y = line(p, YOGHURT.product_id)
    assert y.required == pytest.approx(600)
    assert y.packs == 2
    assert y.uses[0].amount == pytest.approx(600)
    assert p.home_items[0].amount == pytest.approx(4)


def test_override_swapping_product():
    p = plan((1, 4, [kifli("Eggs", 3, "pcs", EGGS)]))
    assert [l.product_id for l in p.lines] == [EGGS.product_id]
    assert line(p, EGGS.product_id).required == pytest.approx(3)
    assert p.home_items == []
    assert p.total_cost == pytest.approx(EGGS.price)


def test_empty_override_contributes_nothing():
    p = plan((1, 4, []))
    assert p.lines == []
    assert p.home_items == []
    assert p.total_cost == 0


def test_none_override_uses_dish_list():
    p = plan((1, 4, None))
    assert line(p, YOGHURT.product_id).required == pytest.approx(200)
    assert [h.name for h in p.home_items] == ["Salt"]


def test_same_dish_with_and_without_override_sums_both():
    p = plan((1, 4), (1, 4, [kifli("Skyr", 300, "g", YOGHURT), home("Garlic", 2, "pcs")]))
    y = line(p, YOGHURT.product_id)
    assert y.required == pytest.approx(500)
    assert y.packs == 2
    assert y.leftover == pytest.approx(300)
    assert [(u.recipe_id, u.ingredient_name, u.amount) for u in y.uses] == [
        (1, "Greek yoghurt", pytest.approx(200)), (1, "Skyr", pytest.approx(300))]
    assert [h.name for h in p.home_items] == ["Garlic", "Salt"]
    assert all(h.recipe_titles == ["Tzatziki"] for h in p.home_items)


def test_override_does_not_mutate_recipes():
    before = TZATZIKI.model_dump()
    plan((1, 8, [kifli("Skyr", 300, "g", YOGHURT)]))
    assert RECIPES[1].model_dump() == before


# --- API -------------------------------------------------------------------------------------

def make_recipe(client, title, servings, ingredients):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "ingredients": ingredients})
    assert r.status_code == 201
    return r.json()["id"]


def kifli_json(name, amount, unit, prod):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


@pytest.fixture
def tzatziki(client):
    return make_recipe(client, "Tzatziki", 4, [kifli_json("Greek yoghurt", 200, "g", YOGHURT),
                                               {"name": "Salt", "source": "home"}])


def test_api_plan_uses_override(client, tzatziki):
    r = client.post("/api/shopping/plan", json={"selections": [{
        "recipe_id": tzatziki, "servings": 8,
        "ingredients": [kifli_json("Eggs", 3, "pcs", EGGS), {"name": "Garlic", "amount": 2, "unit": "pcs",
                                                             "source": "home"}],
    }]})
    assert r.status_code == 200
    data = r.json()
    assert [l["product_id"] for l in data["lines"]] == [EGGS.product_id]
    eggs = data["lines"][0]
    assert eggs["required"] == pytest.approx(6)
    assert eggs["packs"] == 1
    assert eggs["uses"] == [{"recipe_id": tzatziki, "recipe_title": "Tzatziki", "ingredient_name": "Eggs",
                             "amount": pytest.approx(6), "unit": "pcs", "date": None}]
    assert [(h["name"], h["amount"]) for h in data["home_items"]] == [("Garlic", pytest.approx(4))]
    assert data["total_cost"] == pytest.approx(EGGS.price)


def test_api_same_dish_twice_with_and_without_override(client, tzatziki):
    r = client.post("/api/shopping/plan", json={"selections": [
        {"recipe_id": tzatziki, "servings": 4},
        {"recipe_id": tzatziki, "servings": 4, "ingredients": [kifli_json("Skyr", 300, "g", YOGHURT)]},
    ]})
    assert r.status_code == 200
    y = r.json()["lines"][0]
    assert y["product_id"] == YOGHURT.product_id
    assert y["required"] == pytest.approx(500)
    assert y["packs"] == 2
    assert [u["ingredient_name"] for u in y["uses"]] == ["Greek yoghurt", "Skyr"]
    assert [h["name"] for h in r.json()["home_items"]] == ["Salt"]


def test_api_null_override_same_as_absent(client, tzatziki):
    absent = client.post("/api/shopping/plan", json={"selections": [{"recipe_id": tzatziki, "servings": 4}]})
    null = client.post("/api/shopping/plan", json={"selections": [
        {"recipe_id": tzatziki, "servings": 4, "ingredients": None}]})
    assert null.status_code == 200
    assert null.json() == absent.json()


def test_api_empty_override_gives_empty_plan(client, tzatziki):
    r = client.post("/api/shopping/plan", json={"selections": [
        {"recipe_id": tzatziki, "servings": 4, "ingredients": []}]})
    assert r.status_code == 200
    assert r.json() == {"lines": [], "home_items": [], "total_cost": 0}


BAD_ITEMS = {
    "kifli_without_product": {"name": "Yoghurt", "amount": 200, "unit": "g", "source": "kifli"},
    "kifli_without_amount": {"name": "Yoghurt", "source": "kifli", "kifli_product": YOGHURT.model_dump()},
    "amount_without_unit": {"name": "Rice", "amount": 200, "source": "home"},
    "unit_without_amount": {"name": "Rice", "unit": "g", "source": "home"},
    "unknown_unit": {"name": "Rice", "amount": 2, "unit": "bucket", "source": "home"},
    "zero_amount": {"name": "Rice", "amount": 0, "unit": "g", "source": "home"},
    "blank_name": {"name": "  ", "source": "home"},
}


@pytest.mark.parametrize("item", BAD_ITEMS.values(), ids=BAD_ITEMS.keys())
def test_api_bad_override_rejected(client, gateway, tzatziki, item):
    body = {"selections": [{"recipe_id": tzatziki, "servings": 4, "ingredients": [item]}]}
    assert client.post("/api/shopping/plan", json=body).status_code == 422
    assert client.post("/api/shopping/cart", json=body).status_code == 422
    assert gateway.cart_calls == []


def test_api_override_unknown_recipe_404(client):
    r = client.post("/api/shopping/plan", json={"selections": [
        {"recipe_id": 999, "servings": 4, "ingredients": [kifli_json("Eggs", 3, "pcs", EGGS)]}]})
    assert r.status_code == 404


def test_api_refresh_applies_to_override_products(tmp_path):
    gw = FakeGateway()
    client = TestClient(create_app(str(tmp_path / "t.db"), gw))
    a = make_recipe(client, "Tzatziki", 4, [kifli_json("Greek yoghurt", 200, "g", YOGHURT)])
    gw.catalog[EGGS.product_id] = product(EGGS.product_id, EGGS.name, 1500, "10 db", (10, "pcs"), in_stock=False)
    body = {"selections": [{"recipe_id": a, "servings": 4, "ingredients": [kifli_json("Eggs", 3, "pcs", EGGS)]}]}
    stale = client.post("/api/shopping/plan", json=body).json()
    assert stale["lines"][0]["product_id"] == EGGS.product_id
    assert stale["lines"][0]["price"] == pytest.approx(1215)
    fresh = client.post("/api/shopping/plan", json={**body, "refresh": True}).json()
    assert fresh["lines"][0]["product_id"] == EGGS.product_id
    assert fresh["lines"][0]["price"] == pytest.approx(1500)
    assert "unavailable" in fresh["lines"][0]["warnings"]
    saved = client.get(f"/api/recipes/{a}").json()
    assert [i["name"] for i in saved["ingredients"]] == ["Greek yoghurt"]


def test_api_cart_adds_packs_from_override(client, gateway, tzatziki):
    r = client.post("/api/shopping/cart", json={"selections": [
        {"recipe_id": tzatziki, "servings": 8, "ingredients": [kifli_json("Eggs", 6, "pcs", EGGS)]}]})
    assert r.status_code == 200
    assert gateway.cart_calls == [[(EGGS.product_id, 2)]]  # 6 × 2 = 12 eggs → 2 packs of 10
    assert r.json()["added"] == [{"product_id": EGGS.product_id, "packs": 2}]
