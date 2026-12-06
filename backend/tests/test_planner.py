import pytest

from app.models import Ingredient, Recipe, ShoppingRequest, ShoppingSelection
from app.planner import plan_shopping
from tests.fakes import EGGS, FLOUR, YOGHURT, product


def kifli(name, amount, unit, prod):
    return Ingredient(name=name, amount=amount, unit=unit, source="kifli", kifli_product=prod)


def home(name, amount=None, unit=None):
    return Ingredient(name=name, amount=amount, unit=unit, source="home")


def recipe(rid, title, servings, ingredients):
    return Recipe(id=rid, title=title, servings=servings, ingredients=ingredients,
                  updated_at="2026-11-15T00:00:00Z")


TZATZIKI = recipe(1, "Tzatziki", 4, [kifli("Greek yoghurt", 200, "g", YOGHURT), home("Salt")])
CURRY = recipe(2, "Curry", 2, [kifli("Yoghurt", 300, "g", YOGHURT), home("Salt"), home("Rice", 200, "g")])
PANCAKES = recipe(3, "Pancakes", 4, [kifli("Flour", 0.25, "kg", FLOUR), kifli("Eggs", 3, "pcs", EGGS),
                                     home("Milk", 5, "dl")])
RECIPES = {r.id: r for r in (TZATZIKI, CURRY, PANCAKES)}


def plan(*selections, overrides=None, recipes=RECIPES):
    req = ShoppingRequest(selections=[ShoppingSelection(recipe_id=r, servings=s) for r, s in selections],
                      pack_overrides=overrides or {})
    return plan_shopping(recipes, req)


def line(p, product_id):
    return next(l for l in p.lines if l.product_id == product_id)


def test_single_recipe_leftover():
    p = plan((1, 4))
    y = line(p, YOGHURT.product_id)
    assert y.required == pytest.approx(200)
    assert y.unit == "g"
    assert y.packs == 1
    assert y.leftover == pytest.approx(200)
    assert y.cost == pytest.approx(515)
    assert y.warnings == []
    assert y.name == YOGHURT.name
    assert y.image_url == YOGHURT.image_url
    assert y.textual_amount == "400 g"
    assert p.total_cost == pytest.approx(515)


def test_same_product_summed_across_recipes():
    p = plan((1, 4), (2, 2))
    y = line(p, YOGHURT.product_id)
    assert y.required == pytest.approx(500)
    assert y.packs == 2
    assert y.leftover == pytest.approx(300)
    assert y.cost == pytest.approx(1030)
    assert [(u.recipe_id, u.ingredient_name, u.amount) for u in y.uses] == [
        (1, "Greek yoghurt", pytest.approx(200)), (2, "Yoghurt", pytest.approx(300))]
    assert all(u.unit == "g" for u in y.uses)


def test_servings_scale_amounts():
    p = plan((1, 8))  # 2x → 400 g, exactly one pack
    y = line(p, YOGHURT.product_id)
    assert y.required == pytest.approx(400)
    assert y.packs == 1
    assert y.leftover == pytest.approx(0)


def test_same_recipe_twice_counts_twice():
    p = plan((1, 4), (1, 4))
    assert line(p, YOGHURT.product_id).required == pytest.approx(400)
    assert len(line(p, YOGHURT.product_id).uses) == 2


def test_float_tolerance_on_ceil():
    r = recipe(9, "Thirds", 3, [kifli("Yoghurt", 400, "g", YOGHURT)])
    p = plan((9, 1), (9, 1), (9, 1), recipes={9: r})  # 3 × 133.333… = 400.000…
    assert line(p, YOGHURT.product_id).packs == 1


def test_kg_recipe_against_g_pack_and_pieces():
    p = plan((3, 4))
    f = line(p, FLOUR.product_id)
    assert f.required == pytest.approx(250)
    assert f.packs == 1
    assert f.leftover == pytest.approx(750)
    e = line(p, EGGS.product_id)
    assert e.unit == "pcs"
    assert e.required == pytest.approx(3)
    assert e.leftover == pytest.approx(7)


def test_unknown_pack_size():
    mystery = product(42, "Mystery cheese", 990, "1 csomag", None)
    r = recipe(9, "Cheesy", 2, [kifli("Cheese", 150, "g", mystery)])
    l = line(plan((9, 2), recipes={9: r}), 42)
    assert l.packs == 1
    assert l.leftover is None
    assert l.unit == "g"
    assert "unknown_pack_size" in l.warnings


def test_unit_mismatch():
    r = recipe(9, "Odd", 1, [kifli("Yoghurt", 1, "pcs", YOGHURT), kifli("Yoghurt", 500, "g", YOGHURT)])
    l = line(plan((9, 1), recipes={9: r}), YOGHURT.product_id)
    assert "unit_mismatch" in l.warnings
    assert l.leftover is None
    assert l.required == pytest.approx(500)
    assert l.packs == 2


def test_unit_mismatch_only_mismatched_still_one_pack():
    r = recipe(9, "Odd", 1, [kifli("Yoghurt", 1, "pcs", YOGHURT)])
    l = line(plan((9, 1), recipes={9: r}), YOGHURT.product_id)
    assert l.packs == 1
    assert "unit_mismatch" in l.warnings


def test_unavailable_warning():
    gone = product(77, "Gone yoghurt", 300, "150 g", (150, "g"), in_stock=False)
    r = recipe(9, "Sad", 1, [kifli("Yoghurt", 100, "g", gone)])
    l = line(plan((9, 1), recipes={9: r}), 77)
    assert "unavailable" in l.warnings
    assert l.packs == 1


def test_pack_override():
    p = plan((1, 4), overrides={YOGHURT.product_id: 3})
    y = line(p, YOGHURT.product_id)
    assert y.packs == 3
    assert y.leftover == pytest.approx(1000)
    assert y.cost == pytest.approx(1545)
    assert p.total_cost == pytest.approx(1545)


def test_pack_override_zero_and_shortfall():
    p = plan((1, 4), (2, 2), overrides={YOGHURT.product_id: 0})
    y = line(p, YOGHURT.product_id)
    assert y.packs == 0
    assert y.cost == 0
    assert y.leftover == pytest.approx(-500)
    p2 = plan((1, 4), (2, 2), overrides={YOGHURT.product_id: 1})
    assert line(p2, YOGHURT.product_id).leftover == pytest.approx(-100)


def test_home_items_grouped():
    p = plan((1, 4), (2, 4), (3, 4))
    names = [h.name for h in p.home_items]
    assert names == sorted(names, key=str.lower)
    salt = next(h for h in p.home_items if h.name == "Salt")
    assert salt.amount is None
    assert salt.unit is None
    assert salt.recipe_titles == ["Tzatziki", "Curry"]
    rice = next(h for h in p.home_items if h.name == "Rice")
    assert rice.amount == pytest.approx(400)  # scaled 2x
    assert rice.unit == "g"
    milk = next(h for h in p.home_items if h.name == "Milk")
    assert milk.amount == pytest.approx(500)
    assert milk.unit == "ml"


def test_home_items_case_insensitive_names():
    r1 = recipe(8, "A", 1, [home("Salt")])
    r2 = recipe(9, "B", 1, [home(" salt ")])
    p = plan((8, 1), (9, 1), recipes={8: r1, 9: r2})
    assert len(p.home_items) == 1
    assert p.home_items[0].name == "Salt"
    assert p.home_items[0].recipe_titles == ["A", "B"]


def test_lines_sorted_by_name():
    p = plan((3, 4), (1, 4))
    assert [l.name for l in p.lines] == sorted(l.name for l in p.lines)


def test_empty_shopping():
    p = plan()
    assert p.lines == []
    assert p.home_items == []
    assert p.total_cost == 0
