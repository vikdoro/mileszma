from app.kifli.gateway import KifliNotConnected
from app.models import KifliProduct, Pack


def product(pid: int, name: str, price: float, textual: str | None, pack: tuple[float, str] | None,
            in_stock: bool = True) -> KifliProduct:
    return KifliProduct(
        product_id=pid, name=name, price=price,
        image_url=f"https://cdn.kifli.hu/images/grocery/products/{pid}/{pid}.jpg",
        description=None, textual_amount=textual,
        pack=Pack(amount=pack[0], unit=pack[1]) if pack else None, in_stock=in_stock,
    )


YOGHURT = product(75933, "Tarka Natúr görög krémjoghurt", 515, "400 g", (400, "g"))
EGGS = product(101025, "Kifli Szelekció tojás (10 darab)", 1215, "10 db", (10, "pcs"))
FLOUR = product(5001, "Liszt BL55", 349, "1 kg", (1000, "g"))


class FakeGateway:
    def __init__(self, connected: bool = True, catalog: list[KifliProduct] | None = None,
                 checkout: str = "https://www.kifli.hu/rendeles/kosar"):
        self.connected = connected
        self.catalog = {p.product_id: p for p in (catalog or [YOGHURT, EGGS, FLOUR])}
        self.checkout = checkout
        self.cart_calls: list[list[tuple[int, int]]] = []
        self.searches: list[str] = []

    def _check(self) -> None:
        if not self.connected:
            raise KifliNotConnected()

    async def is_connected(self) -> bool:
        return self.connected

    async def search(self, keyword: str) -> list[KifliProduct]:
        self._check()
        self.searches.append(keyword)
        return [p for p in self.catalog.values() if keyword.lower() in p.name.lower()][:5]

    async def get_products(self, ids: list[int]) -> dict[int, KifliProduct]:
        self._check()
        return {i: self.catalog[i] for i in ids if i in self.catalog}

    async def add_to_cart(self, items: list[tuple[int, int]]) -> None:
        self._check()
        self.cart_calls.append(list(items))

    async def checkout_url(self) -> str:
        self._check()
        return self.checkout
