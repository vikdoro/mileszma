"""Pin tool arguments to the live Kifli MCP input schemas (checked 2026-11-15); no network."""

import asyncio

import pytest

from app.kifli.gateway import KifliNotConnected
from app.kifli.mapping import SEARCH_FIELDS
from app.kifli.mcp_gateway import McpKifliGateway

RESPONSES = {
    "batch_search_products": {"result": {"results": [{"products": []}]}},
    "get_product_details": {"result": {}},
    "add_items_to_cart": {"result": {"success": True}},
    "get_checkout_link": {"result": "https://www.kifli.hu/rendeles/kosar"},
}


@pytest.fixture
def calls(tmp_path, monkeypatch):
    gw = McpKifliGateway(str(tmp_path / "auth.json"))
    recorded: list[tuple[str, dict]] = []

    async def fake_call(tool, arguments):
        recorded.append((tool, arguments))
        return RESPONSES[tool]

    monkeypatch.setattr(gw, "_call", fake_call)
    return gw, recorded


def test_search_puts_everything_inside_queries(calls):
    gw, recorded = calls
    asyncio.run(gw.search("joghurt"))
    tool, args = recorded[0]
    assert tool == "batch_search_products"
    assert set(args) <= {"queries", "context"}  # schema: queries is the only real top-level param
    assert args["queries"] == [{"keyword": "joghurt", "include_fields": SEARCH_FIELDS}]
    assert args["context"]


def test_product_details_args(calls):
    gw, recorded = calls
    asyncio.run(gw.get_products([1, 2]))
    tool, args = recorded[0]
    assert tool == "get_product_details"
    assert args["product_ids"] == [1, 2]
    assert args["include_description"] is True
    assert set(args) <= {"product_ids", "include_description", "context"}


def test_add_to_cart_args(calls):
    gw, recorded = calls
    asyncio.run(gw.add_to_cart([(75933, 2)]))
    tool, args = recorded[0]
    assert tool == "add_items_to_cart"
    assert args["items"] == [{"productId": 75933, "quantity": 2}]
    assert set(args) <= {"items", "context"}


def test_checkout_link(calls):
    gw, recorded = calls
    assert asyncio.run(gw.checkout_url()) == "https://www.kifli.hu/rendeles/kosar"
    assert recorded[0][0] == "get_checkout_link"


def test_not_connected_without_tokens(tmp_path):
    gw = McpKifliGateway(str(tmp_path / "auth.json"))
    assert asyncio.run(gw.is_connected()) is False
    with pytest.raises(KifliNotConnected):
        asyncio.run(gw.search("joghurt"))


class _Text:
    type = "text"

    def __init__(self, text):
        self.text = text


class _Result:
    def __init__(self, text, structured=None, is_error=False):
        self.content = [_Text(text)]
        self.structured_content = structured
        self.is_error = is_error


def test_unwrap_prefers_structured_content():
    from app.kifli.mcp_gateway import _unwrap
    raw = _unwrap("t", _Result('{"success": true}', {"result": {"success": True, "x": 1}}))
    assert raw == {"result": {"success": True, "x": 1}}


def test_unwrap_wraps_bare_text_json():
    # Live server: text content is the bare payload, without the {"result": …} wrapper.
    from app.kifli.mcp_gateway import _unwrap
    assert _unwrap("t", _Result('{"success": true, "results": []}')) == {"result": {"success": True, "results": []}}


def test_unwrap_plain_text():
    from app.kifli.mcp_gateway import _unwrap
    assert _unwrap("t", _Result("https://www.kifli.hu/x")) == {"result": "https://www.kifli.hu/x"}


def test_unwrap_error():
    from app.kifli.mcp_gateway import _unwrap
    with pytest.raises(RuntimeError):
        _unwrap("t", _Result("bad input", is_error=True))


def test_checkout_url_is_hungarian(calls, monkeypatch):
    gw, recorded = calls

    async def english(tool, arguments):
        return {"result": {"checkout_link": "https://www.kifli.hu/en-HU/pay-by-link?origin=MCP"}}

    monkeypatch.setattr(gw, "_call", english)
    assert asyncio.run(gw.checkout_url()) == "https://www.kifli.hu/pay-by-link?origin=MCP"
