"""Milestone 3 feature 5: filling the cart from the plan.

Spec: docs/milestones/03-kifli-order/05-filling-the-cart-from-the-plan.md
"""

import asyncio
import datetime as dt

import httpx
import pytest
from fastapi.testclient import TestClient

from app.db import PlanRepo
from app.kifli.gateway import KifliNotConnected
from app.main import create_app
from app.models import Ingredient, PlanEntry, PlanSlot, Recipe
from app.planner import selections_from_slots
from tests.fakes import EGGS, FLOUR, YOGHURT, FakeGateway, product
from tests.postgres import FIXED_HOUSEHOLD_ID

URL = "/api/shopping/range/cart"
D1, D2, D3 = "2026-12-07", "2026-12-08", "2026-12-09"


@pytest.fixture
def gateway():
    return FakeGateway()


@pytest.fixture
def db_path(pg_url):
    return pg_url


@pytest.fixture
def client(db_path, gateway):
    return TestClient(create_app(db_path, gateway))


# --- Helpers --------------------------------------------------------------------------------


def kifli(name, prod, amount, unit):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


def home(name, amount=None, unit=None):
    return {"name": name, "amount": amount, "unit": unit, "source": "home", "kifli_product": None}


def make_dish(client, title, servings=4, ingredients=()):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "ingredients": list(ingredients)})
    assert r.status_code == 201
    return r.json()["id"]


def placement(dish, servings=None, ingredients=None, ordered=False, cook=None):
    return {"leftover": False, "dish": dish, "servings": servings, "cook": cook, "ingredients": ingredients,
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
    return put_slot(client, day, meal, *marked)


def get_plan(client, start=D1, end=D3):
    r = client.get("/api/plan", params={"start": start, "end": end})
    assert r.status_code == 200
    return r.json()


def flags(client, start=D1, end=D3):
    """(date, meal, dish, leftover) -> ordered, for every entry in the range."""
    return {(s["date"], s["meal"], e["dish"], e["leftover"]): e["ordered"]
            for s in get_plan(client, start, end) for e in s["entries"]}


def any_ordered(client, start="2026-12-01", end="2026-12-31"):
    return any(flags(client, start, end).values())


def cart(client, start=D1, end=D3, **extra):
    return client.post(URL, json={"start": start, "end": end, **extra})


def ok_cart(client, start=D1, end=D3, **extra):
    r = cart(client, start, end, **extra)
    assert r.status_code == 200, r.text
    return r.json()


def line(plan, prod):
    return next(l for l in plan["lines"] if l["product_id"] == prod.product_id)


def ref(dish_id, title, date, meal="ebed"):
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


# --- Filling the cart -----------------------------------------------------------------------


def test_fills_cart_and_returns_plan_and_checkout(client, gateway, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", placement(tzatziki, servings=8))   # 400 g yoghurt, 4 eggs
    put_slot(client, D2, "ebed", placement(pogacsa))                # 500 g flour
    put_slot(client, D3, "vacsora", placement(tzatziki, servings=6))  # 300 g yoghurt, 3 eggs
    data = ok_cart(client)
    # lines sorted by name: Kifli Szelekció tojás, Liszt BL55, Tarka ... joghurt
    assert gateway.cart_calls == [[(EGGS.product_id, 1), (FLOUR.product_id, 1), (YOGHURT.product_id, 2)]]
    assert data["added"] == [{"product_id": EGGS.product_id, "packs": 1},
                             {"product_id": FLOUR.product_id, "packs": 1},
                             {"product_id": YOGHURT.product_id, "packs": 2}]
    assert data["checkout_url"] == gateway.checkout
    assert set(data) == {"plan", "added", "checkout_url", "marked_ordered"}
    plan = data["plan"]
    assert line(plan, YOGHURT)["required"] == pytest.approx(700)
    assert line(plan, YOGHURT)["packs"] == 2
    assert [h["name"] for h in plan["home_items"]] == ["Só"]
    assert plan["total_cost"] == pytest.approx(EGGS.price + FLOUR.price + 2 * YOGHURT.price)
    assert plan["dishes_without_ingredients"] == []
    assert plan["skipped_ordered"] == []


def test_contributing_placements_read_back_ordered(client, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = ok_cart(client)
    assert flags(client) == {(D1, "ebed", tzatziki, False): True, (D2, "ebed", pogacsa, False): True}
    assert data["marked_ordered"] == [ref(tzatziki, "Tzatziki", D1), ref(pogacsa, "Pogácsa", D2)]


def test_pack_overrides_applied(client, gateway, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = ok_cart(client, pack_overrides={str(YOGHURT.product_id): 3, str(EGGS.product_id): 0})
    assert gateway.cart_calls == [[(FLOUR.product_id, 1), (YOGHURT.product_id, 3)]]
    assert data["added"] == [{"product_id": FLOUR.product_id, "packs": 1},
                             {"product_id": YOGHURT.product_id, "packs": 3}]
    assert line(data["plan"], EGGS)["packs"] == 0  # still in the plan, just not added


def test_refreshes_prices_and_stock(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    gateway.catalog[YOGHURT.product_id] = product(YOGHURT.product_id, YOGHURT.name, 600, "400 g", (400, "g"),
                                                  in_stock=False)
    data = ok_cart(client)
    y = line(data["plan"], YOGHURT)
    assert y["price"] == pytest.approx(600)
    assert "unavailable" in y["warnings"]
    saved = client.get(f"/api/recipes/{tzatziki}").json()
    assert saved["ingredients"][0]["kifli_product"]["price"] == pytest.approx(YOGHURT.price)


def test_refresh_flag_in_body_is_ignored(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    gateway.catalog[YOGHURT.product_id] = product(YOGHURT.product_id, YOGHURT.name, 600, "400 g", (400, "g"))
    data = ok_cart(client, refresh=False)
    assert line(data["plan"], YOGHURT)["price"] == pytest.approx(600)


def test_placement_with_override_uses_override(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki, ingredients=[kifli("Liszt", FLOUR, 1500, "g")]))
    ok_cart(client)
    assert gateway.cart_calls == [[(FLOUR.product_id, 2)]]
    assert flags(client) == {(D1, "ebed", tzatziki, False): True}


# --- Which placements are marked --------------------------------------------------------------


def test_placement_whose_products_all_overridden_to_zero_is_marked(client, gateway, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = ok_cart(client, pack_overrides={str(FLOUR.product_id): 0})
    assert gateway.cart_calls == [[(EGGS.product_id, 1), (YOGHURT.product_id, 1)]]
    assert flags(client) == {(D1, "ebed", tzatziki, False): True, (D2, "ebed", pogacsa, False): True}
    assert ref(pogacsa, "Pogácsa", D2) in data["marked_ordered"]


def test_home_only_and_empty_dishes_are_marked(client, gateway, tzatziki):
    home_only = make_dish(client, "Saláta", 2, [home("Paradicsom", 2, "pcs")])
    empty = make_dish(client, "Rakott krumpli")
    put_slot(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D1, "vacsora", placement(home_only))
    put_slot(client, D2, "ebed", placement(empty))
    data = ok_cart(client)
    assert gateway.cart_calls == [[(EGGS.product_id, 1), (YOGHURT.product_id, 1)]]
    assert flags(client) == {(D1, "ebed", tzatziki, False): True, (D1, "vacsora", home_only, False): True,
                             (D2, "ebed", empty, False): True}
    assert data["plan"]["dishes_without_ingredients"] == [
        {"dish_id": empty, "title": "Rakott krumpli", "dates": [D2]}]
    assert data["marked_ordered"] == [ref(tzatziki, "Tzatziki", D1), ref(home_only, "Saláta", D1, "vacsora"),
                                      ref(empty, "Rakott krumpli", D2)]


def test_marked_list_order_matches_selection_order(client, tzatziki, pogacsa):
    put_slot(client, D2, "reggeli", placement(tzatziki))
    put_slot(client, D1, "vacsora", placement(tzatziki))
    put_slot(client, D1, "ebed", placement(pogacsa), placement(tzatziki))
    data = ok_cart(client)
    assert data["marked_ordered"] == [
        ref(pogacsa, "Pogácsa", D1, "ebed"),
        ref(tzatziki, "Tzatziki", D1, "ebed"),
        ref(tzatziki, "Tzatziki", D1, "vacsora"),
        ref(tzatziki, "Tzatziki", D2, "reggeli"),
    ]
    assert all(flags(client).values())


def test_only_contributing_placements_marked(client, tzatziki, pogacsa):
    put_slot(client, "2026-12-06", "ebed", placement(tzatziki))           # before the range
    put_slot(client, "2026-12-10", "ebed", placement(tzatziki))           # after the range
    put_slot(client, D1, "ebed", leftover(tzatziki), placement(pogacsa))  # leftovers entry of the same dish
    put_slot(client, D2, "ebed", leftover())
    put_slot(client, D2, "vacsora", not_cooking=True)
    put_slot(client, D3, "ebed", placement(tzatziki))
    ok_cart(client)
    assert flags(client, "2026-12-06", "2026-12-10") == {
        ("2026-12-06", "ebed", tzatziki, False): False,
        (D1, "ebed", tzatziki, True): False,
        (D1, "ebed", pogacsa, False): True,
        (D2, "ebed", None, True): False,
        (D3, "ebed", tzatziki, False): True,
        ("2026-12-10", "ebed", tzatziki, False): False,
    }


def test_marking_changes_nothing_else(client, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", placement(pogacsa),
             placement(tzatziki, servings=6, ingredients=[kifli("Joghurt", YOGHURT, 300, "g")]), leftover())
    before_plan = get_plan(client)
    before_dish = client.get(f"/api/recipes/{tzatziki}").json()
    ok_cart(client)
    after_plan = get_plan(client)
    for slot in before_plan:
        for e in slot["entries"]:
            if not e["leftover"]:
                e["ordered"] = True
    assert after_plan == before_plan  # same entries, positions, servings, overrides, cooks; only the flag changed
    assert client.get(f"/api/recipes/{tzatziki}").json() == before_dish  # updated_at untouched


def test_marked_placement_with_cook_keeps_cook(client, tzatziki):
    r = client.put("/api/settings/team", json=[{"id": "me", "name": "Én"}, {"name": "Anna"}])
    assert r.status_code == 200
    anna = r.json()[1]["id"]
    put_slot(client, D1, "ebed", placement(tzatziki, cook=anna))
    ok_cart(client)
    entry = get_plan(client)[0]["entries"][0]
    assert (entry["cook"], entry["ordered"]) == (anna, True)


def test_marked_placement_stays_ordered_when_saved_back(client, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki, servings=6))
    ok_cart(client)
    slot = get_plan(client)[0]
    again = put_slot(client, D1, "ebed", *slot["entries"])  # the client sends the entries back as read
    assert again["entries"][0]["ordered"] is True


# --- Ordered placements and include_ordered ----------------------------------------------------


def test_ordered_placements_skipped_by_default(client, gateway, tzatziki, pogacsa):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = ok_cart(client)
    assert gateway.cart_calls == [[(FLOUR.product_id, 1)]]
    assert data["plan"]["skipped_ordered"] == [ref(tzatziki, "Tzatziki", D1)]
    assert data["marked_ordered"] == [ref(pogacsa, "Pogácsa", D2)]
    assert all(flags(client).values())


def test_include_ordered_adds_them_again(client, gateway, tzatziki, pogacsa):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    put_slot(client, D2, "ebed", placement(pogacsa))
    data = ok_cart(client, include_ordered=True)
    assert gateway.cart_calls == [[(EGGS.product_id, 1), (FLOUR.product_id, 1), (YOGHURT.product_id, 1)]]
    assert data["plan"]["skipped_ordered"] == []
    assert data["marked_ordered"] == [ref(tzatziki, "Tzatziki", D1), ref(pogacsa, "Pogácsa", D2)]
    assert all(flags(client).values())


def test_second_call_orders_nothing(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    ok_cart(client)
    r = cart(client)
    assert r.status_code == 400
    assert r.json()["detail"] == "nothing_to_order"
    assert len(gateway.cart_calls) == 1


def test_second_call_with_include_ordered_orders_again(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    ok_cart(client)
    ok_cart(client, include_ordered=True)
    assert len(gateway.cart_calls) == 2
    assert all(flags(client).values())


def test_placement_changed_after_cart_is_ordered_again(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    ok_cart(client)
    put_slot(client, D1, "ebed", placement(tzatziki, servings=8, ordered=True))  # servings change clears it
    ok_cart(client)
    assert gateway.cart_calls[1] == [(EGGS.product_id, 1), (YOGHURT.product_id, 1)]
    assert all(flags(client).values())


# --- Errors: nothing marked -------------------------------------------------------------------


def test_not_connected_409_nothing_marked(db_path, tzatziki):
    gw = FakeGateway(connected=False)
    client = TestClient(create_app(db_path, gw))
    put_slot(client, D1, "ebed", placement(tzatziki))
    r = cart(client)
    assert r.status_code == 409
    assert r.json()["detail"] == "kifli_not_connected"
    assert gw.cart_calls == []
    assert not any_ordered(client)


def test_not_connected_wins_over_empty_range(db_path):
    client = TestClient(create_app(db_path, FakeGateway(connected=False)))
    r = cart(client)
    assert r.status_code == 409
    assert r.json()["detail"] == "kifli_not_connected"


def test_empty_range_400(client, gateway):
    r = cart(client)
    assert r.status_code == 400
    assert r.json()["detail"] == "nothing_to_order"
    assert gateway.cart_calls == []


def test_only_home_items_and_empty_dishes_400_nothing_marked(client, gateway):
    home_only = make_dish(client, "Saláta", 2, [home("Paradicsom", 2, "pcs")])
    empty = make_dish(client, "Rakott krumpli")
    put_slot(client, D1, "ebed", placement(home_only))
    put_slot(client, D2, "ebed", placement(empty))
    r = cart(client)
    assert r.status_code == 400
    assert r.json()["detail"] == "nothing_to_order"
    assert gateway.cart_calls == []
    assert not any_ordered(client)


def test_all_packs_overridden_to_zero_400_nothing_marked(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    r = cart(client, pack_overrides={str(YOGHURT.product_id): 0, str(EGGS.product_id): 0})
    assert r.status_code == 400
    assert r.json()["detail"] == "nothing_to_order"
    assert gateway.cart_calls == []
    assert not any_ordered(client)


def test_everything_ordered_400(client, gateway, tzatziki):
    put_ordered(client, D1, "ebed", placement(tzatziki))
    r = cart(client)
    assert r.status_code == 400
    assert r.json()["detail"] == "nothing_to_order"
    assert gateway.cart_calls == []


def test_bad_range_422(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    r = cart(client, D3, D1)
    assert r.status_code == 422
    assert r.json()["detail"] == "bad_range"
    assert gateway.cart_calls == []
    assert not any_ordered(client)


@pytest.mark.parametrize("body", [
    {"end": D1}, {"start": D1}, {"start": "nope", "end": D1}, {"start": D1, "end": D1, "include_ordered": None},
    {"start": D1, "end": D1, "pack_overrides": {"x": 1}},
])
def test_invalid_body_422(client, body):
    assert client.post(URL, json=body).status_code == 422


def test_add_to_cart_fails_with_disconnect_nothing_marked(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    gateway.fail_add = KifliNotConnected()
    r = cart(client)
    assert r.status_code == 409
    assert r.json()["detail"] == "kifli_not_connected"
    assert not any_ordered(client)


def test_add_to_cart_error_nothing_marked(db_path, gateway, tzatziki):
    client = TestClient(create_app(db_path, gateway), raise_server_exceptions=False)
    put_slot(client, D1, "ebed", placement(tzatziki))
    gateway.fail_add = RuntimeError("kifli down")
    r = cart(client)
    assert r.status_code == 500
    assert not any_ordered(client)


def test_refresh_error_nothing_added_or_marked(db_path, gateway, tzatziki):
    client = TestClient(create_app(db_path, gateway), raise_server_exceptions=False)
    put_slot(client, D1, "ebed", placement(tzatziki))
    gateway.fail_products = RuntimeError("kifli down")
    r = cart(client)
    assert r.status_code == 500
    assert gateway.cart_calls == []
    assert not any_ordered(client)


@pytest.mark.parametrize("error", [RuntimeError("no link"), KifliNotConnected()])
def test_checkout_url_failure_keeps_marks_and_returns_null_link(client, gateway, tzatziki, error):
    put_slot(client, D1, "ebed", placement(tzatziki))
    gateway.fail_checkout = error
    data = ok_cart(client)
    assert data["checkout_url"] is None
    assert data["added"] == [{"product_id": EGGS.product_id, "packs": 1},
                             {"product_id": YOGHURT.product_id, "packs": 1}]
    assert len(gateway.cart_calls) == 1
    assert all(flags(client).values())
    r = cart(client)  # a retry does not fill the cart twice
    assert r.status_code == 400
    assert len(gateway.cart_calls) == 1


# --- Double submit ---------------------------------------------------------------------------


def test_double_submit_fills_cart_once(db_path):
    gw = FakeGateway()
    gw.add_delay = 0.05  # the first call is still inside add_to_cart when the second arrives
    app = create_app(db_path, gw)

    async def run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            r = await ac.post("/api/recipes", json={"title": "Pogácsa", "servings": 4,
                                                    "ingredients": [kifli("Liszt", FLOUR, 500, "g")]})
            dish = r.json()["id"]
            r = await ac.put(f"/api/plan/{D1}/ebed", json={"entries": [placement(dish)]})
            assert r.status_code == 200
            body = {"start": D1, "end": D3}
            return await asyncio.gather(ac.post(URL, json=body), ac.post(URL, json=body))

    first, second = asyncio.run(run())
    assert sorted([first.status_code, second.status_code]) == [200, 400]
    assert gw.cart_calls == [[(FLOUR.product_id, 1)]]


# --- Old endpoint unchanged --------------------------------------------------------------------


def test_hand_picked_cart_marks_nothing(client, gateway, tzatziki):
    put_slot(client, D1, "ebed", placement(tzatziki))
    r = client.post("/api/shopping/cart", json={"selections": [{"recipe_id": tzatziki, "servings": 4}]})
    assert r.status_code == 200
    assert "marked_ordered" not in r.json()
    assert not any_ordered(client)


# --- Building blocks -------------------------------------------------------------------------


def test_mark_ordered_repo_method(db_path, client, tzatziki, pogacsa):
    put_slot(client, D1, "ebed", leftover(tzatziki), placement(tzatziki), placement(pogacsa))
    put_slot(client, D2, "ebed", placement(tzatziki))
    PlanRepo(db_path).mark_ordered(FIXED_HOUSEHOLD_ID, [(dt.date(2026, 12, 7), "ebed", tzatziki)])
    assert flags(client) == {
        (D1, "ebed", tzatziki, True): False,
        (D1, "ebed", tzatziki, False): True,
        (D1, "ebed", pogacsa, False): False,
        (D2, "ebed", tzatziki, False): False,
    }
    PlanRepo(db_path).mark_ordered(FIXED_HOUSEHOLD_ID, [])  # no keys: nothing happens
    assert sum(flags(client).values()) == 1


def test_selections_carry_meal():
    dish = Recipe(id=1, title="Tzatziki", servings=4, updated_at="2026-12-01T00:00:00Z",
                  ingredients=[Ingredient(**kifli("Joghurt", YOGHURT, 200, "g"))])
    slots = [PlanSlot(date=dt.date(2026, 12, 7), meal="vacsora", not_cooking=False,
                      entries=[PlanEntry(leftover=False, dish=1, servings=None, cook=None)])]
    selections, _, _ = selections_from_slots(slots, {1: dish}, ["ebed", "vacsora"])
    assert [(s.recipe_id, s.date, s.meal) for s in selections] == [(1, dt.date(2026, 12, 7), "vacsora")]
