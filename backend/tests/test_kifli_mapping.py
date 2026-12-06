"""Samples captured from the live Kifli MCP server on 2026-11-15 (descriptions shortened)."""

import pytest

from app.kifli.mapping import SEARCH_FIELDS, extract_checkout_url, map_product_details, map_search_result

SEARCH_RAW = {"result": {"success": True, "results": [{"query": {"keyword": "natúr joghurt"}, "products": [
    {"productId": 75927, "price": 161, "productName": "Tarka Kefir 3,5%", "textualAmount": "150 g",
     "imgPath": "/images/grocery/products/75927/75927-1646234757137.jpg",
     "pricePerUnit": {"full": 1073.33, "currency": "Ft"}, "inStock": True, "currency": "Ft",
     "badges": ["promoted", "local-brand"]},
    {"productId": 106858, "price": 287.1, "productName": "Miil Natúr krémjoghurt 10%", "textualAmount": "400 g",
     "imgPath": "/images/grocery/products/106858/106858-1743127522257.jpeg", "inStock": False, "currency": "Ft",
     "xtraMembershipRequired": True, "originalPrice": 319, "discountPercentage": 10},
    {"productId": 71743, "price": 729, "productName": "Fuchs tojás (6 darab)", "textualAmount": "6 db",
     "currency": "Ft"},
    {"productId": 999, "imgPath": "/images/x.png"},
], "total_found": 7, "success": True}], "total_queries": 1, "successful": 1, "failed": 0}}

DETAILS_RAW = {"result": {
    "32899": {"productId": 32899, "name": "Danone Danonino Eper-Banán joghurt", "brand": None,
              "textualAmount": "70 g",
              "prices": {"originalPrice": 259, "salePrice": 229, "unitPrice": 3271.43, "currency": "HUF"},
              "stock": {"maxAvailableAmount": 50, "availabilityStatus": "AVAILABLE"},
              "description": "Danone, Danonino, élőflórás eper-banán ízű joghurt.",
              "countriesOfOrigin": ["Lengyelország"]},
    "71743": {"productId": 71743, "name": "Fuchs tojás (6 darab)", "brand": None, "textualAmount": "6 db",
              "prices": {"originalPrice": 729, "salePrice": None, "unitPrice": 121.5, "currency": "HUF"},
              "stock": {"maxAvailableAmount": 0, "availabilityStatus": "SOLD_OUT"},
              "description": "A Fuchs tojásai."},
}}


def test_search_fields_requested():
    assert set(SEARCH_FIELDS) >= {"productName", "price", "textualAmount", "imgPath", "inStock"}


def test_map_search_result():
    products = map_search_result(SEARCH_RAW)
    assert [p.product_id for p in products] == [75927, 106858, 71743]  # 999 has no name → skipped
    kefir, miil, eggs = products
    assert kefir.name == "Tarka Kefir 3,5%"
    assert kefir.price == pytest.approx(161)
    assert kefir.image_url == "https://cdn.kifli.hu/images/grocery/products/75927/75927-1646234757137.jpg"
    assert kefir.textual_amount == "150 g"
    assert kefir.pack.amount == pytest.approx(150) and kefir.pack.unit == "g"
    assert kefir.description is None
    assert kefir.in_stock is True
    assert miil.price == pytest.approx(287.1)
    assert miil.in_stock is False
    assert eggs.image_url is None
    assert eggs.in_stock is True
    assert eggs.pack.unit == "pcs" and eggs.pack.amount == 6


def test_map_search_result_empty():
    raw = {"result": {"success": True, "results": [{"query": {}, "products": [], "total_found": 0}]}}
    assert map_search_result(raw) == []


def test_map_product_details():
    got = map_product_details(DETAILS_RAW)
    assert set(got) == {32899, 71743}
    yog = got[32899]
    assert yog.name == "Danone Danonino Eper-Banán joghurt"
    assert yog.price == pytest.approx(229)  # salePrice wins
    assert yog.description.startswith("Danone, Danonino")
    assert yog.pack.amount == pytest.approx(70) and yog.pack.unit == "g"
    assert yog.in_stock is True
    assert yog.image_url is None
    eggs = got[71743]
    assert eggs.price == pytest.approx(729)  # falls back to originalPrice
    assert eggs.in_stock is False


@pytest.mark.parametrize("raw", [
    {"result": "https://www.kifli.hu/rendeles/kosar?x=1"},
    {"result": {"url": "https://www.kifli.hu/rendeles/kosar?x=1"}},
    {"result": {"message": "Open this link: https://www.kifli.hu/rendeles/kosar?x=1 to finish"}},
])
def test_extract_checkout_url(raw):
    assert extract_checkout_url(raw) == "https://www.kifli.hu/rendeles/kosar?x=1"


def test_extract_checkout_url_missing():
    with pytest.raises(ValueError):
        extract_checkout_url({"result": {"success": False}})
