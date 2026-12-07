"""Pure shopping planning. See docs/recipe-cart-app.md#shopping-plan."""

import math

from app.models import (
    DishWithoutIngredients, HomeItem, Ingredient, KifliProduct, PlanSlot, Recipe, ShoppingLine, ShoppingPlan,
    ShoppingRequest, ShoppingSelection, SkippedPlacement, Use,
)
from app.units import to_base

TOLERANCE = 1e-9


def _ceil(x: float) -> int:
    return math.ceil(x - TOLERANCE)


def _line(prod: KifliProduct, uses: list[Use], override: int | None) -> ShoppingLine:
    pack = prod.pack
    unit = pack.unit if pack else uses[0].unit
    required = sum(u.amount for u in uses if u.unit == unit)
    mismatch = pack is not None and any(u.unit != unit for u in uses)
    warnings: list[str] = []

    if pack is None:
        packs = 1
        warnings.append("unknown_pack_size")
    elif mismatch:
        packs = max(1, _ceil(required / pack.amount))
        warnings.append("unit_mismatch")
    else:
        packs = _ceil(required / pack.amount)
    if not prod.in_stock:
        warnings.append("unavailable")

    if override is not None:
        packs = override
    leftover = round(packs * pack.amount - required, 2) if pack and not mismatch else None

    return ShoppingLine(
        product_id=prod.product_id, name=prod.name, image_url=prod.image_url, price=prod.price,
        textual_amount=prod.textual_amount, pack=pack, required=required, unit=unit, packs=packs,
        leftover=leftover, cost=round(packs * prod.price, 2), warnings=warnings, uses=uses,
    )


def plan_shopping(recipes: dict[int, Recipe], req: ShoppingRequest) -> ShoppingPlan:
    products: dict[int, KifliProduct] = {}
    uses: dict[int, list[Use]] = {}
    home: dict[tuple[str, str | None], HomeItem] = {}

    for sel in req.selections:
        recipe = recipes[sel.recipe_id]
        scale = sel.servings / recipe.servings
        for ing in sel.ingredients if sel.ingredients is not None else recipe.ingredients:
            amount, unit = _scaled(ing, scale)
            if ing.source == "kifli" and ing.kifli_product:
                pid = ing.kifli_product.product_id
                products.setdefault(pid, ing.kifli_product)
                uses.setdefault(pid, []).append(Use(
                    recipe_id=recipe.id, recipe_title=recipe.title, ingredient_name=ing.name,
                    amount=amount, unit=unit, date=sel.date))
            else:
                item = home.setdefault((ing.name.strip().lower(), unit), HomeItem(
                    name=ing.name.strip(), amount=None, unit=unit, recipe_titles=[]))
                if amount is not None:
                    item.amount = (item.amount or 0) + amount
                if recipe.title not in item.recipe_titles:
                    item.recipe_titles.append(recipe.title)

    lines = sorted((_line(products[pid], u, req.pack_overrides.get(pid)) for pid, u in uses.items()),
                   key=lambda l: l.name)
    return ShoppingPlan(
        lines=lines,
        home_items=sorted(home.values(), key=lambda h: h.name.lower()),
        total_cost=round(sum(l.cost for l in lines), 2),
    )


def selections_from_slots(
    slots: list[PlanSlot], dishes: dict[int, Recipe], meal_order: list[str], include_ordered: bool = False,
) -> tuple[list[ShoppingSelection], list[DishWithoutIngredients], list[SkippedPlacement]]:
    """Turn the placements in plan slots into shopping selections (range shopping).

    Ordered placements are left out and reported as skipped, unless include_ordered."""
    position = {meal: pos for pos, meal in enumerate(meal_order)}
    selections: list[ShoppingSelection] = []
    skipped: list[SkippedPlacement] = []
    empty_dates: dict[int, set] = {}
    for slot in sorted((s for s in slots if s.meal in position), key=lambda s: (s.date, position[s.meal])):
        if slot.not_cooking:
            continue
        for entry in slot.entries:
            dish = dishes.get(entry.dish) if entry.dish is not None else None
            if entry.leftover or dish is None:
                continue
            if entry.ordered and not include_ordered:
                skipped.append(SkippedPlacement(dish_id=dish.id, title=dish.title, date=slot.date, meal=slot.meal))
                continue
            selections.append(ShoppingSelection(
                recipe_id=dish.id, servings=entry.servings or dish.servings, ingredients=entry.ingredients,
                date=slot.date, meal=slot.meal))
            if not (dish.ingredients if entry.ingredients is None else entry.ingredients):
                empty_dates.setdefault(dish.id, set()).add(slot.date)
    without = sorted(
        (DishWithoutIngredients(dish_id=i, title=dishes[i].title, dates=sorted(d)) for i, d in empty_dates.items()),
        key=lambda x: (x.dates[0], x.title))
    return selections, without, skipped


def _scaled(ing: Ingredient, scale: float) -> tuple[float | None, str | None]:
    if ing.amount is None or ing.unit is None:
        return None, None
    return to_base(ing.amount * scale, ing.unit)
