"""Map raw Kifli MCP tool results (the JSON inside the text content) to KifliProduct."""

import re

from app.models import KifliProduct, Pack
from app.units import parse_textual_amount

IMAGE_BASE = "https://cdn.kifli.hu"
SEARCH_FIELDS = ["productName", "price", "textualAmount", "imgPath", "inStock"]

_URL = re.compile(r"https://[^\s\"'<>]+")


def _pack(textual_amount: str | None) -> Pack | None:
    size = parse_textual_amount(textual_amount) if textual_amount else None
    return Pack(amount=size.amount, unit=size.unit) if size else None


def map_search_result(raw: dict) -> list[KifliProduct]:
    results = raw["result"].get("results") or []
    products = results[0].get("products", []) if results else []
    return [
        KifliProduct(
            product_id=p["productId"],
            name=p["productName"],
            price=p["price"],
            image_url=IMAGE_BASE + p["imgPath"] if p.get("imgPath") else None,
            description=None,
            textual_amount=p.get("textualAmount"),
            pack=_pack(p.get("textualAmount")),
            in_stock=p.get("inStock", True),
        )
        for p in products
        if p.get("productName")
    ]


def map_product_details(raw: dict) -> dict[int, KifliProduct]:
    out: dict[int, KifliProduct] = {}
    for key, d in raw["result"].items():
        prices = d.get("prices") or {}
        price = prices.get("salePrice")
        if price is None:
            price = prices.get("originalPrice")
        out[int(key)] = KifliProduct(
            product_id=int(key),
            name=d["name"],
            price=price,
            image_url=None,
            description=d.get("description"),
            textual_amount=d.get("textualAmount"),
            pack=_pack(d.get("textualAmount")),
            in_stock=(d.get("stock") or {}).get("availabilityStatus") == "AVAILABLE",
        )
    return out


def _strings(value) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, list):
        return [s for v in value for s in _strings(v)]
    return []


def extract_checkout_url(raw: dict) -> str:
    for text in _strings(raw.get("result")):
        if match := _URL.search(text):
            return match.group(0)
    raise ValueError("no checkout URL in result")
