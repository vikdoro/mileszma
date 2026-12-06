import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import EGGS, YOGHURT, FakeGateway, product


def make_recipe(client, title, servings, ingredients):
    r = client.post("/api/recipes", json={"title": title, "servings": servings, "ingredients": ingredients})
    assert r.status_code == 201
    return r.json()["id"]


def kifli_ing(name, amount, unit, prod):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


@pytest.fixture
def two_recipes(client):
    a = make_recipe(client, "Tzatziki", 4, [kifli_ing("Greek yoghurt", 200, "g", YOGHURT),
                                             {"name": "Salt", "source": "home"}])
    b = make_recipe(client, "Curry", 2, [kifli_ing("Yoghurt", 300, "g", YOGHURT),
                                          kifli_ing("Eggs", 2, "pcs", EGGS)])
    return a, b


def test_plan(client, two_recipes):
    a, b = two_recipes
    r = client.post("/api/shopping/plan", json={"selections": [{"recipe_id": a, "servings": 4},
                                                            {"recipe_id": b, "servings": 2}]})
    assert r.status_code == 200
    plan = r.json()
    y = next(l for l in plan["lines"] if l["product_id"] == YOGHURT.product_id)
    assert y["packs"] == 2
    assert y["leftover"] == pytest.approx(300)
    assert plan["home_items"][0]["name"] == "Salt"
    assert plan["total_cost"] == pytest.approx(2 * 515 + 1215)


def test_plan_unknown_recipe_404(client):
    r = client.post("/api/shopping/plan", json={"selections": [{"recipe_id": 999, "servings": 1}]})
    assert r.status_code == 404


def test_plan_servings_validation(client, two_recipes):
    a, _ = two_recipes
    r = client.post("/api/shopping/plan", json={"selections": [{"recipe_id": a, "servings": 0}]})
    assert r.status_code == 422


def test_plan_refresh_uses_fresh_prices_without_saving(tmp_path):
    gw = FakeGateway()
    client = TestClient(create_app(str(tmp_path / "t.db"), gw))
    a = make_recipe(client, "Tzatziki", 4, [kifli_ing("Greek yoghurt", 200, "g", YOGHURT)])
    gw.catalog[YOGHURT.product_id] = product(YOGHURT.product_id, YOGHURT.name, 600, "400 g", (400, "g"),
                                             in_stock=False)
    body = {"selections": [{"recipe_id": a, "servings": 4}]}
    stale = client.post("/api/shopping/plan", json=body).json()
    assert stale["lines"][0]["price"] == pytest.approx(515)
    fresh = client.post("/api/shopping/plan", json={**body, "refresh": True}).json()
    assert fresh["lines"][0]["price"] == pytest.approx(600)
    assert "unavailable" in fresh["lines"][0]["warnings"]
    saved = client.get(f"/api/recipes/{a}").json()
    assert saved["ingredients"][0]["kifli_product"]["price"] == pytest.approx(515)


def test_cart_adds_packs_and_returns_checkout(client, gateway, two_recipes):
    a, b = two_recipes
    r = client.post("/api/shopping/cart", json={
        "selections": [{"recipe_id": a, "servings": 4}, {"recipe_id": b, "servings": 2}],
        "pack_overrides": {str(EGGS.product_id): 0},
    })
    assert r.status_code == 200
    data = r.json()
    assert gateway.cart_calls == [[(YOGHURT.product_id, 2)]]
    assert data["added"] == [{"product_id": YOGHURT.product_id, "packs": 2}]
    assert data["checkout_url"] == gateway.checkout
    assert {l["product_id"] for l in data["plan"]["lines"]} == {YOGHURT.product_id, EGGS.product_id}


def test_cart_empty_plan_400(client):
    r = client.post("/api/shopping/cart", json={"selections": []})
    assert r.status_code == 400
    assert r.json()["detail"] == "nothing_to_order"


def test_cart_not_connected_409(tmp_path):
    gw = FakeGateway(connected=False)
    client = TestClient(create_app(str(tmp_path / "t.db"), gw))
    a = make_recipe(client, "Tzatziki", 4, [kifli_ing("Greek yoghurt", 200, "g", YOGHURT)])
    r = client.post("/api/shopping/cart", json={"selections": [{"recipe_id": a, "servings": 4}]})
    assert r.status_code == 409
    assert r.json()["detail"] == "kifli_not_connected"
    assert gw.cart_calls == []


def test_kifli_status(client, tmp_path):
    assert client.get("/api/kifli/status").json() == {"connected": True}
    off = TestClient(create_app(str(tmp_path / "o.db"), FakeGateway(connected=False)))
    assert off.get("/api/kifli/status").json() == {"connected": False}


def test_kifli_search(client, gateway):
    r = client.get("/api/kifli/search", params={"q": "joghurt"})
    assert r.status_code == 200
    assert [p["product_id"] for p in r.json()] == [YOGHURT.product_id]
    assert gateway.searches == ["joghurt"]


def test_kifli_search_requires_q(client):
    assert client.get("/api/kifli/search").status_code == 422
    assert client.get("/api/kifli/search", params={"q": ""}).status_code == 422


def test_kifli_search_not_connected(tmp_path):
    off = TestClient(create_app(str(tmp_path / "o.db"), FakeGateway(connected=False)))
    r = off.get("/api/kifli/search", params={"q": "joghurt"})
    assert r.status_code == 409
    assert r.json()["detail"] == "kifli_not_connected"


def test_kifli_product(client):
    r = client.get(f"/api/kifli/products/{EGGS.product_id}")
    assert r.status_code == 200
    assert r.json()["name"] == EGGS.name
    assert client.get("/api/kifli/products/1").status_code == 404
