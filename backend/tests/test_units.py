import pytest

from app.units import PackSize, parse_textual_amount, to_base


@pytest.mark.parametrize("amount,unit,expected", [
    (200, "g", (200, "g")),
    (2, "dkg", (20, "g")),
    (1.5, "kg", (1500, "g")),
    (250, "ml", (250, "ml")),
    (3, "cl", (30, "ml")),
    (2, "dl", (200, "ml")),
    (0.5, "l", (500, "ml")),
    (3, "pcs", (3, "pcs")),
    (3, "db", (3, "pcs")),
    (2, "ks", (2, "pcs")),
    (1, "piece", (1, "pcs")),
    (1, "KG", (1000, "g")),
])
def test_to_base(amount, unit, expected):
    value, base = to_base(amount, unit)
    assert value == pytest.approx(expected[0])
    assert base == expected[1]


def test_to_base_unknown_unit():
    with pytest.raises(ValueError):
        to_base(1, "cup")


@pytest.mark.parametrize("text,expected", [
    ("400 g", PackSize(400, "g")),
    ("70 g", PackSize(70, "g")),
    ("1 kg", PackSize(1000, "g")),
    ("1,5 l", PackSize(1500, "ml")),
    ("0.5 l", PackSize(500, "ml")),
    ("6 db", PackSize(6, "pcs")),
    ("10 db", PackSize(10, "pcs")),
    ("4 x 125 g", PackSize(500, "g")),
    ("4x125 g", PackSize(500, "g")),
    ("  250 ml ", PackSize(250, "ml")),
])
def test_parse_textual_amount(text, expected):
    got = parse_textual_amount(text)
    assert got is not None
    assert got.unit == expected.unit
    assert got.amount == pytest.approx(expected.amount)


@pytest.mark.parametrize("text", ["", "1 csomag", "kb. 1 kg", "g"])
def test_parse_textual_amount_unparseable(text):
    assert parse_textual_amount(text) is None
