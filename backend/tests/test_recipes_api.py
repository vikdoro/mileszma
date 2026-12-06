import pytest

from tests.fakes import YOGHURT


def yoghurt_json():
    return YOGHURT.model_dump()


def tzatziki(**over):
    body = {
        "title": "Tzatziki", "servings": 4, "steps": ["Grate cucumber", "Mix"], "notes": "",
        "ingredients": [
            {"name": "Greek yoghurt", "amount": 200, "unit": "g", "source": "kifli",
             "kifli_product": yoghurt_json()},
            {"name": "Salt", "amount": None, "unit": None, "source": "home", "kifli_product": None},
        ],
    }
    body.update(over)
    return body


def test_create_and_get(client):
    r = client.post("/api/recipes", json=tzatziki())
    assert r.status_code == 201
    created = r.json()
    assert isinstance(created["id"], int)
    assert created["updated_at"]
    assert [i["name"] for i in created["ingredients"]] == ["Greek yoghurt", "Salt"]
    assert created["ingredients"][0]["kifli_product"]["product_id"] == YOGHURT.product_id
    assert created["ingredients"][0]["kifli_product"]["pack"] == {"amount": 400, "unit": "g"}
    got = client.get(f"/api/recipes/{created['id']}").json()
    assert got == created


def test_list_sorted_case_insensitive(client):
    for t in ["pancakes", "Curry", "apple pie"]:
        client.post("/api/recipes", json=tzatziki(title=t))
    rows = client.get("/api/recipes").json()
    assert [r["title"] for r in rows] == ["apple pie", "Curry", "pancakes"]
    assert rows[0]["ingredient_count"] == 2
    assert set(rows[0]) == {"id", "title", "servings", "ingredient_count", "updated_at", "meals", "side"}


def test_update_replaces(client):
    rid = client.post("/api/recipes", json=tzatziki()).json()["id"]
    body = tzatziki(title="Tzatziki XL", servings=8, ingredients=[
        {"name": "Garlic", "amount": 2, "unit": "pcs", "source": "home"}])
    r = client.put(f"/api/recipes/{rid}", json=body)
    assert r.status_code == 200
    got = client.get(f"/api/recipes/{rid}").json()
    assert got["title"] == "Tzatziki XL"
    assert got["servings"] == 8
    assert [i["name"] for i in got["ingredients"]] == ["Garlic"]


def test_delete(client):
    rid = client.post("/api/recipes", json=tzatziki()).json()["id"]
    assert client.delete(f"/api/recipes/{rid}").status_code == 204
    assert client.get(f"/api/recipes/{rid}").status_code == 404
    assert client.delete(f"/api/recipes/{rid}").status_code == 404


def test_missing_recipe_404(client):
    assert client.get("/api/recipes/999").status_code == 404
    assert client.put("/api/recipes/999", json=tzatziki()).status_code == 404


def test_server_fields_ignored(client):
    r = client.post("/api/recipes", json={**tzatziki(), "id": 777, "updated_at": "1999-01-01"})
    assert r.json()["id"] != 777
    assert r.json()["updated_at"] != "1999-01-01"


def test_home_source_drops_product(client):
    body = tzatziki(ingredients=[{"name": "Yoghurt", "amount": 200, "unit": "g", "source": "home",
                                  "kifli_product": yoghurt_json()}])
    r = client.post("/api/recipes", json=body)
    assert r.status_code == 201
    assert r.json()["ingredients"][0]["kifli_product"] is None


def test_title_trimmed(client):
    r = client.post("/api/recipes", json=tzatziki(title="  Tzatziki  "))
    assert r.json()["title"] == "Tzatziki"


def test_persists_across_app_instances(tmp_path, gateway):
    from fastapi.testclient import TestClient
    from app.main import create_app
    db = str(tmp_path / "p.db")
    rid = TestClient(create_app(db, gateway)).post("/api/recipes", json=tzatziki()).json()["id"]
    assert TestClient(create_app(db, gateway)).get(f"/api/recipes/{rid}").status_code == 200


def ing(**over):
    base = {"name": "Yoghurt", "amount": 200, "unit": "g", "source": "home", "kifli_product": None}
    base.update(over)
    return base


@pytest.mark.parametrize("body", [
    tzatziki(title=""),
    tzatziki(title="   "),
    tzatziki(title="x" * 201),
    tzatziki(servings=0),
    tzatziki(ingredients=[ing(name="  ")]),
    tzatziki(ingredients=[ing(name="x" * 101)]),
    tzatziki(ingredients=[ing(source="garden")]),
    tzatziki(ingredients=[ing(amount=0)]),
    tzatziki(ingredients=[ing(amount=-1)]),
    tzatziki(ingredients=[ing(unit="cup")]),
    tzatziki(ingredients=[ing(unit=None)]),
    tzatziki(ingredients=[ing(amount=None, unit="g")]),
    tzatziki(ingredients=[ing(source="kifli", kifli_product=None)]),
    tzatziki(ingredients=[ing(source="kifli", amount=None, unit=None, kifli_product=YOGHURT.model_dump())]),
], ids=["empty-title", "blank-title", "long-title", "zero-servings", "blank-ing-name", "long-ing-name",
        "bad-source", "zero-amount", "negative-amount", "unknown-unit", "amount-without-unit",
        "unit-without-amount", "kifli-without-product", "kifli-without-amount"])
def test_validation_422(client, body):
    assert client.post("/api/recipes", json=body).status_code == 422
