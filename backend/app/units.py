"""Unit conversion and Kifli pack-size parsing. See docs/recipe-cart-app.md#units."""

import re
from dataclasses import dataclass
from typing import Literal

BaseUnit = Literal["g", "ml", "pcs"]

UNITS: dict[str, tuple[float, BaseUnit]] = {
    "g": (1, "g"), "dkg": (10, "g"), "kg": (1000, "g"),
    "ml": (1, "ml"), "cl": (10, "ml"), "dl": (100, "ml"), "l": (1000, "ml"),
    "pcs": (1, "pcs"), "db": (1, "pcs"), "ks": (1, "pcs"), "piece": (1, "pcs"),
}

_NUMBER = r"\d+(?:[.,]\d+)?"
_TEXTUAL = re.compile(rf"^(?:({_NUMBER})\s*x\s*)?({_NUMBER})\s*([a-z]+)$", re.IGNORECASE)


@dataclass(frozen=True)
class PackSize:
    amount: float
    unit: BaseUnit


def is_known_unit(unit: str) -> bool:
    return unit.lower() in UNITS


def to_base(amount: float, unit: str) -> tuple[float, BaseUnit]:
    try:
        factor, base = UNITS[unit.lower()]
    except KeyError:
        raise ValueError(f"unknown unit: {unit!r}") from None
    return amount * factor, base


def _number(text: str) -> float:
    return float(text.replace(",", "."))


def parse_textual_amount(text: str) -> PackSize | None:
    match = _TEXTUAL.match(text.strip())
    if not match or not is_known_unit(match.group(3)):
        return None
    count, amount, unit = match.groups()
    total = _number(amount) * (_number(count) if count else 1)
    value, base = to_base(total, unit)
    return PackSize(value, base)
