from urllib.parse import parse_qs, urlsplit

import pytest

from app.kifli.urls import hungarian_kifli_url, with_ui_locale


@pytest.mark.parametrize("url,expected", [
    ("https://www.kifli.hu/en-HU/75933", "https://www.kifli.hu/75933"),
    ("https://www.kifli.hu/en-HU/", "https://www.kifli.hu/"),
    ("https://www.kifli.hu/en-HU", "https://www.kifli.hu/"),
    ("https://www.kifli.hu/EN-hu/oldal/kifli-mcp-server?x=1#top", "https://www.kifli.hu/oldal/kifli-mcp-server?x=1#top"),
    ("https://kifli.hu/de-DE/pay-by-link?origin=MCP", "https://kifli.hu/pay-by-link?origin=MCP"),
    ("https://www.kifli.hu/pay-by-link?origin=MCP", "https://www.kifli.hu/pay-by-link?origin=MCP"),
    ("https://www.kifli.hu/75933-tarka-natur", "https://www.kifli.hu/75933-tarka-natur"),
    ("https://www.kifli.hu/en", "https://www.kifli.hu/en"),
    ("https://example.com/en-HU/x", "https://example.com/en-HU/x"),
    ("https://notkifli.hu/en-HU/x", "https://notkifli.hu/en-HU/x"),
    ("not a url", "not a url"),
])
def test_hungarian_kifli_url(url, expected):
    assert hungarian_kifli_url(url) == expected


def query(url):
    return parse_qs(urlsplit(url).query)


def test_with_ui_locale_adds_param_and_keeps_others():
    url = "https://identity.kifli.hu/oauth2/authorize?response_type=code&client_id=abc&state=x%2Fy"
    out = with_ui_locale(url)
    assert out.startswith("https://identity.kifli.hu/oauth2/authorize?")
    q = query(out)
    assert q["ui_locales"] == ["hu"]
    assert q["client_id"] == ["abc"]
    assert q["state"] == ["x/y"]
    assert q["response_type"] == ["code"]


def test_with_ui_locale_replaces_existing():
    out = with_ui_locale("https://identity.kifli.hu/oauth2/authorize?ui_locales=en&a=1")
    assert query(out)["ui_locales"] == ["hu"]
    assert query(out)["a"] == ["1"]


def test_with_ui_locale_without_query():
    assert query(with_ui_locale("https://identity.kifli.hu/oauth2/authorize"))["ui_locales"] == ["hu"]
