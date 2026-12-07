"""Milestone 4, feature 1: the KIFLI_ENABLED switch in the backend.

Spec: docs/milestones/04-kifli-switch/01-the-switch-in-the-backend.md
"""

import pytest
from fastapi.testclient import TestClient

import app.kifli.mcp_gateway as mcp_gateway
import app.main as main
from app.main import create_app
from tests.fakes import EGGS, YOGHURT, FakeGateway, product


def kifli_ing(name, amount, unit, prod):
    return {"name": name, "amount": amount, "unit": unit, "source": "kifli", "kifli_product": prod.model_dump()}


@pytest.fixture
def off(tmp_path):
    return TestClient(create_app(str(tmp_path / "off.db"), None))


@pytest.fixture
def on(tmp_path):
    return TestClient(create_app(str(tmp_path / "on.db"), FakeGateway()))


# --- Reading the variable -------------------------------------------------------------------

@pytest.mark.parametrize("value", ["1", "true", "True", "TRUE", "tRuE", " true ", "1\n"])
def test_enabled_values(value):
    assert main.kifli_enabled({"KIFLI_ENABLED": value}) is True


@pytest.mark.parametrize("value", ["", "0", "false", "False", "yes", "on", "2", "enabled", "truee"])
def test_disabled_values(value):
    assert main.kifli_enabled({"KIFLI_ENABLED": value}) is False


def test_unset_is_off():
    assert main.kifli_enabled({}) is False
    assert main.kifli_enabled({"OTHER": "1"}) is False


# --- State endpoint -------------------------------------------------------------------------

def test_config_off(off):
    r = off.get("/api/config")
    assert r.status_code == 200
    assert r.json() == {"kifli_enabled": False}


def test_config_on(on):
    r = on.get("/api/config")
    assert r.status_code == 200
    assert r.json() == {"kifli_enabled": True}


def test_config_on_even_when_not_connected(tmp_path):
    client = TestClient(create_app(str(tmp_path / "nc.db"), FakeGateway(connected=False)))
    assert client.get("/api/config").json() == {"kifli_enabled": True}


# --- Kifli and cart endpoints answer 404 when off -------------------------------------------

@pytest.mark.parametrize("method,path,kwargs", [
    ("get", "/api/kifli/status", {}),
    ("get", "/api/kifli/search?q=joghurt", {}),
    ("get", "/api/kifli/search", {}),
    ("get", f"/api/kifli/products/{YOGHURT.product_id}", {}),
    ("get", "/api/kifli/login", {"follow_redirects": False}),
    ("get", "/api/kifli/callback?code=abc&state=xyz", {"follow_redirects": False}),
    ("post", "/api/shopping/cart", {"json": {"selections": [{"recipe_id": 1, "servings": 1}]}}),
    ("post", "/api/shopping/range/cart", {"json": {"start": "2026-12-01", "end": "2026-12-07"}}),
    ("post", "/api/shopping/range/cart", {"json": {}}),
])
def test_kifli_and_cart_endpoints_404_when_off(off, method, path, kwargs):
    r = getattr(off, method)(path, **kwargs)
    assert r.status_code == 404
    assert r.json() == {"detail": "Not Found"}


def test_kifli_endpoints_still_work_when_on(on):
    assert on.get("/api/kifli/status").json() == {"connected": True}
    assert on.get("/api/kifli/search?q=joghurt").status_code == 200
    assert on.get(f"/api/kifli/products/{YOGHURT.product_id}").status_code == 200


# --- What keeps working when off ------------------------------------------------------------

def test_linked_ingredient_saves_and_reads_back_when_off(off):
    body = {"title": "Tzatziki", "servings": 4, "ingredients": [
        kifli_ing("Greek yoghurt", 200, "g", YOGHURT), {"name": "Salt", "source": "home"}]}
    r = off.post("/api/recipes", json=body)
    assert r.status_code == 201
    rid = r.json()["id"]
    ings = off.get(f"/api/recipes/{rid}").json()["ingredients"]
    assert ings[0]["source"] == "kifli"
    assert ings[0]["kifli_product"] == YOGHURT.model_dump()
    renamed = {**body, "ingredients": [kifli_ing("Joghurt", 250, "g", YOGHURT), body["ingredients"][1]]}
    r = off.put(f"/api/recipes/{rid}", json=renamed)
    assert r.status_code == 200
    assert r.json()["ingredients"][0]["kifli_product"] == YOGHURT.model_dump()


def test_link_kept_across_off_then_on(tmp_path):
    db = str(tmp_path / "shared.db")
    off = TestClient(create_app(db, None))
    rid = off.post("/api/recipes", json={"title": "Rántotta", "servings": 2, "ingredients": [
        kifli_ing("Tojás", 4, "pcs", EGGS)]}).json()["id"]
    on = TestClient(create_app(db, FakeGateway()))
    assert on.get(f"/api/recipes/{rid}").json()["ingredients"][0]["kifli_product"] == EGGS.model_dump()


def test_shopping_plan_with_refresh_uses_stored_prices_when_off(off):
    rid = off.post("/api/recipes", json={"title": "Tzatziki", "servings": 4, "ingredients": [
        kifli_ing("Greek yoghurt", 200, "g", YOGHURT)]}).json()["id"]
    r = off.post("/api/shopping/plan", json={"selections": [{"recipe_id": rid, "servings": 4}], "refresh": True})
    assert r.status_code == 200
    assert r.json()["lines"][0]["price"] == pytest.approx(YOGHURT.price)


def test_shopping_plan_with_refresh_override_ingredients_when_off(off):
    rid = off.post("/api/recipes", json={"title": "Tzatziki", "servings": 4, "ingredients": [
        {"name": "Salt", "source": "home"}]}).json()["id"]
    cheap = product(YOGHURT.product_id, YOGHURT.name, 100, "400 g", (400, "g"))
    r = off.post("/api/shopping/plan", json={"refresh": True, "selections": [
        {"recipe_id": rid, "servings": 4, "ingredients": [kifli_ing("Yoghurt", 200, "g", cheap)]}]})
    assert r.status_code == 200
    assert r.json()["lines"][0]["price"] == pytest.approx(100)


def test_range_plan_with_refresh_works_when_off(off):
    rid = off.post("/api/recipes", json={"title": "Tzatziki", "servings": 4, "ingredients": [
        kifli_ing("Greek yoghurt", 200, "g", YOGHURT)]}).json()["id"]
    meal = off.get("/api/settings/meals").json()[0]["id"]
    put = off.put(f"/api/plan/2026-12-08/{meal}", json={"not_cooking": False, "entries": [{"dish": rid}]})
    assert put.status_code == 200
    for refresh in (True, False):
        r = off.post("/api/shopping/range/plan", json={"start": "2026-12-08", "end": "2026-12-08", "refresh": refresh})
        assert r.status_code == 200
        assert r.json()["lines"][0]["product_id"] == YOGHURT.product_id
        assert r.json()["lines"][0]["price"] == pytest.approx(YOGHURT.price)


def test_range_plan_bad_range_still_422_when_off(off):
    r = off.post("/api/shopping/range/plan", json={"start": "2026-12-09", "end": "2026-12-08"})
    assert r.status_code == 422


def test_ordered_marker_kept_when_slot_saved_off(tmp_path):
    db = str(tmp_path / "ordered.db")
    gw = FakeGateway()
    on = TestClient(create_app(db, gw))
    rid = on.post("/api/recipes", json={"title": "Tzatziki", "servings": 4, "ingredients": [
        kifli_ing("Greek yoghurt", 200, "g", YOGHURT)]}).json()["id"]
    meal = on.get("/api/settings/meals").json()[0]["id"]
    on.put(f"/api/plan/2026-12-08/{meal}", json={"not_cooking": False, "entries": [{"dish": rid}]})
    filled = on.post("/api/shopping/range/cart", json={"start": "2026-12-08", "end": "2026-12-08"})
    assert filled.status_code == 200
    off = TestClient(create_app(db, None))
    slot = off.get("/api/plan?start=2026-12-08&end=2026-12-08").json()[0]
    assert slot["entries"][0]["ordered"] is True
    entry = {**slot["entries"][0]}
    saved = off.put(f"/api/plan/2026-12-08/{meal}", json={"not_cooking": False, "entries": [entry]})
    assert saved.status_code == 200
    assert saved.json()["entries"][0]["ordered"] is True


# --- Startup: the module-level app ----------------------------------------------------------

class _GatewaySpy:
    created: list[str] = []

    def __init__(self, auth_path: str):
        type(self).created.append(auth_path)


@pytest.fixture
def spy(monkeypatch, tmp_path):
    _GatewaySpy.created = []
    monkeypatch.setattr(mcp_gateway, "McpKifliGateway", _GatewaySpy)
    monkeypatch.setattr(main, "DATA_DIR", tmp_path)
    monkeypatch.setenv("KIFLI_APP_DB", str(tmp_path / "app.db"))
    return _GatewaySpy


def test_default_app_off_creates_no_gateway(monkeypatch, tmp_path, spy):
    monkeypatch.delenv("KIFLI_ENABLED", raising=False)
    app = main._default_app()
    assert spy.created == []
    assert not (tmp_path / "kifli_auth.json").exists()
    client = TestClient(app)
    assert client.get("/api/config").json() == {"kifli_enabled": False}
    assert client.get("/api/kifli/status").status_code == 404
    assert not (tmp_path / "kifli_auth.json").exists()
    assert spy.created == []


def test_default_app_explicitly_off(monkeypatch, tmp_path, spy):
    monkeypatch.setenv("KIFLI_ENABLED", "0")
    main._default_app()
    assert spy.created == []


@pytest.mark.parametrize("value", ["1", "true", "True"])
def test_default_app_on_creates_gateway(monkeypatch, tmp_path, spy, value):
    monkeypatch.setenv("KIFLI_ENABLED", value)
    app = main._default_app()
    assert spy.created == [str(tmp_path / "kifli_auth.json")]
    assert TestClient(app).get("/api/config").json() == {"kifli_enabled": True}
