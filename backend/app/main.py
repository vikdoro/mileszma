import asyncio
import logging
import os
from collections.abc import Callable, Mapping
from datetime import date
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel

from app.db import InUseError, PlanRepo, RecipeRepo, SettingsError, SettingsRepo
from app.kifli.gateway import KifliGateway, KifliNotConnected
from app.models import (
    Ingredient, KifliProduct, PlanEntry, PlanEntryIn, PlanSlot, PlanSlotIn, Recipe, RecipeIn, RecipeSummary, SettingItem, SettingItemsIn,
    RangeCartRequest, RangeShoppingPlan, RangeShoppingRequest, ShoppingPlan, ShoppingRequest, ShoppingSelection,
    SkippedPlacement,
)
from app.planner import plan_shopping, selections_from_slots

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
# The local database started by `supabase start`.
DEFAULT_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")
# Seeded by the households migration.
FIXED_HOUSEHOLD_ID = 1

logger = logging.getLogger(__name__)


def kifli_enabled(env: Mapping[str, str]) -> bool:
    return env.get("KIFLI_ENABLED", "").strip().lower() in {"1", "true"}


class AppConfig(BaseModel):
    kifli_enabled: bool


class Added(BaseModel):
    product_id: int
    packs: int


class CartResult(BaseModel):
    plan: ShoppingPlan
    added: list[Added]
    checkout_url: str


class RangeCartResult(BaseModel):
    plan: RangeShoppingPlan
    added: list[Added]
    checkout_url: str | None
    marked_ordered: list[SkippedPlacement]


def fixed_household(request: Request) -> int:
    """Every request's household until accounts exist."""
    return FIXED_HOUSEHOLD_ID


def create_app(
    database_url: str,
    gateway: KifliGateway | None,
    today: Callable[[], date] = date.today,
    current_household: Callable[[Request], int] = fixed_household,
) -> FastAPI:
    """A `gateway` of None means Kifli is off: the Kifli and cart routes are not registered."""
    repo = RecipeRepo(database_url)
    settings = SettingsRepo(database_url)
    plan_repo = PlanRepo(database_url)
    app = FastAPI(title="Kifli recipes")
    cart_lock = asyncio.Lock()  # serialises range-cart calls (double submit)

    @app.exception_handler(KifliNotConnected)
    async def _not_connected(_request: Request, _exc: KifliNotConnected) -> JSONResponse:
        return JSONResponse({"detail": "kifli_not_connected"}, status_code=409)

    def _household(request: Request) -> int:
        return current_household(request)

    Household = Annotated[int, Depends(_household)]

    def _get_recipe(household: int, recipe_id: int) -> Recipe:
        recipe = repo.get(household, recipe_id)
        if recipe is None:
            raise HTTPException(404, "recipe_not_found")
        return recipe

    def _check_meals(household: int, meals: list[str]) -> None:
        if len(set(meals)) != len(meals):
            raise HTTPException(422, "duplicate_meal")
        known = {m.id for m in settings.list_meals(household)}
        if any(m not in known for m in meals):
            raise HTTPException(422, "unknown_meal")

    # --- Config ------------------------------------------------------------------------------

    @app.get("/api/config")
    def get_config() -> AppConfig:
        return AppConfig(kifli_enabled=gateway is not None)

    # --- Recipes -----------------------------------------------------------------------------

    @app.get("/api/recipes")
    def list_recipes(household: Household) -> list[RecipeSummary]:
        return repo.list(household)

    @app.post("/api/recipes", status_code=201)
    def create_recipe(body: RecipeIn, household: Household) -> Recipe:
        _check_meals(household, body.meals)
        return repo.create(household, body)

    @app.get("/api/recipes/{recipe_id}")
    def get_recipe(recipe_id: int, household: Household) -> Recipe:
        return _get_recipe(household, recipe_id)

    @app.put("/api/recipes/{recipe_id}")
    def update_recipe(recipe_id: int, body: RecipeIn, household: Household) -> Recipe:
        _check_meals(household, body.meals)
        recipe = repo.update(household, recipe_id, body)
        if recipe is None:
            raise HTTPException(404, "recipe_not_found")
        return recipe

    @app.delete("/api/recipes/{recipe_id}", status_code=204)
    def delete_recipe(recipe_id: int, household: Household) -> Response:
        try:
            found = repo.delete(household, recipe_id, today())
        except InUseError as err:
            raise HTTPException(409, {"code": err.code, "items": err.items}) from err
        if not found:
            raise HTTPException(404, "recipe_not_found")
        return Response(status_code=204)

    # --- Settings ----------------------------------------------------------------------------

    @app.get("/api/settings/meals")
    def get_meals(household: Household) -> list[SettingItem]:
        return settings.list_meals(household)

    @app.put("/api/settings/meals")
    def put_meals(body: SettingItemsIn, household: Household) -> list[SettingItem]:
        try:
            return settings.save_meals(household, body, today())
        except SettingsError as err:
            raise HTTPException(422, str(err)) from err
        except InUseError as err:
            raise HTTPException(409, {"code": err.code, "items": err.items}) from err

    @app.get("/api/settings/team")
    def get_team(household: Household) -> list[SettingItem]:
        return settings.list_team(household)

    @app.put("/api/settings/team")
    def put_team(body: SettingItemsIn, household: Household) -> list[SettingItem]:
        try:
            return settings.save_team(household, body, today())
        except SettingsError as err:
            raise HTTPException(422, str(err)) from err
        except InUseError as err:
            raise HTTPException(409, {"code": err.code, "items": err.items}) from err

    # --- Plan --------------------------------------------------------------------------------

    @app.get("/api/plan")
    def get_plan(start: date, end: date, household: Household) -> list[PlanSlot]:
        if start > end:
            raise HTTPException(422, "bad_range")
        order = {m.id: pos for pos, m in enumerate(settings.list_meals(household))}
        slots = [s for s in plan_repo.list_range(household, start, end) if s.meal in order]
        return sorted(slots, key=lambda s: (s.date, order[s.meal]))

    @app.put("/api/plan/{day}/{meal}")
    def put_plan_slot(day: date, meal: str, body: PlanSlotIn, household: Household) -> PlanSlot:
        if meal not in {m.id for m in settings.list_meals(household)}:
            raise HTTPException(422, "unknown_meal")
        keys = [(e.leftover, e.dish) for e in body.entries]
        if len(set(keys)) != len(keys):
            raise HTTPException(422, "duplicate_entry")
        dish_ids = [e.dish for e in body.entries if e.dish is not None]
        dishes = repo.get_many(household, dish_ids)
        if any(i not in dishes for i in dish_ids):
            raise HTTPException(422, "unknown_dish")
        team = settings.list_team(household)
        team_ids = {p.id for p in team}
        if any(e.cook is not None and e.cook not in team_ids for e in body.entries):
            raise HTTPException(422, "unknown_cook")
        main_user = team[0].id if team else None
        stored = {
            e.dish: e
            for s in plan_repo.list_range(household, day, day) if s.meal == meal
            for e in s.entries if not e.leftover
        }
        entries = [
            PlanEntry(
                leftover=e.leftover, dish=e.dish,
                servings=None if e.leftover or e.servings == dishes[e.dish].servings else e.servings,
                cook=None if e.leftover or e.cook == main_user else e.cook,
                ingredients=None if e.leftover else e.ingredients,
                ordered=not e.leftover and _still_ordered(e, stored.get(e.dish), dishes[e.dish].servings),
            )
            for e in body.entries
        ]
        return plan_repo.save_slot(household, day, meal, body.not_cooking, entries)

    # --- Shopping ----------------------------------------------------------------------------

    async def _plan(
        household: int, req: ShoppingRequest, refresh: bool, recipes: dict[int, Recipe] | None = None,
    ) -> ShoppingPlan:
        if recipes is None:
            recipes = repo.get_many(household, [s.recipe_id for s in req.selections])
        missing = [s.recipe_id for s in req.selections if s.recipe_id not in recipes]
        if missing:
            raise HTTPException(404, f"recipe_not_found: {missing[0]}")
        if refresh and gateway is not None and await gateway.is_connected():
            lists = [r.ingredients for r in recipes.values()] + [
                s.ingredients for s in req.selections if s.ingredients is not None]
            ids = sorted({i.kifli_product.product_id for ings in lists for i in ings if i.kifli_product})
            fresh = await gateway.get_products(ids)
            recipes = {rid: _with_fresh_prices(r, fresh) for rid, r in recipes.items()}
            req = req.model_copy(update={"selections": [
                s if s.ingredients is None else s.model_copy(update={"ingredients": _fresh_ingredients(s.ingredients, fresh)})
                for s in req.selections]})
        return plan_shopping(recipes, req)

    @app.post("/api/shopping/plan")
    async def plan(req: ShoppingRequest, household: Household) -> ShoppingPlan:
        return await _plan(household, req, req.refresh)

    async def _range_plan(
        household: int, start: date, end: date, pack_overrides: dict[int, int], include_ordered: bool, refresh: bool,
    ) -> tuple[RangeShoppingPlan, list[ShoppingSelection], dict[int, Recipe]]:
        slots = plan_repo.list_range(household, start, end)
        dish_ids = [e.dish for s in slots for e in s.entries if e.dish is not None]
        meal_order = [m.id for m in settings.list_meals(household)]
        dishes = repo.get_many(household, dish_ids)
        selections, without, skipped = selections_from_slots(slots, dishes, meal_order, include_ordered)
        shopping_plan = await _plan(
            household, ShoppingRequest(selections=selections, pack_overrides=pack_overrides, refresh=refresh), refresh,
            {s.recipe_id: dishes[s.recipe_id] for s in selections})
        range_shopping_plan = RangeShoppingPlan(
            **shopping_plan.model_dump(), dishes_without_ingredients=without, skipped_ordered=skipped)
        return range_shopping_plan, selections, dishes

    @app.post("/api/shopping/range/plan")
    async def range_plan(req: RangeShoppingRequest, household: Household) -> RangeShoppingPlan:
        if req.start > req.end:
            raise HTTPException(422, "bad_range")
        shopping_plan, _selections, _dishes = await _range_plan(
            household, req.start, req.end, req.pack_overrides, req.include_ordered, req.refresh)
        return shopping_plan

    if gateway is not None:
        @app.post("/api/shopping/range/cart")
        async def range_cart(req: RangeCartRequest, household: Household) -> RangeCartResult:
            if req.start > req.end:
                raise HTTPException(422, "bad_range")
            async with cart_lock:
                if not await gateway.is_connected():
                    raise KifliNotConnected()
                shopping_plan, selections, dishes = await _range_plan(
                    household, req.start, req.end, req.pack_overrides, req.include_ordered, refresh=True)
                items = [(line.product_id, line.packs) for line in shopping_plan.lines if line.packs > 0]
                if not items:
                    raise HTTPException(400, "nothing_to_order")
                await gateway.add_to_cart(items)
                # The products are in the cart now: mark first, so a failing checkout link can't lead to a second fill.
                plan_repo.mark_ordered(household, [(s.date, s.meal, s.recipe_id) for s in selections])
                try:
                    checkout_url = await gateway.checkout_url()
                except Exception:
                    logger.exception("checkout_url failed after the range cart was filled")
                    checkout_url = None
            return RangeCartResult(
                plan=shopping_plan,
                added=[Added(product_id=pid, packs=packs) for pid, packs in items],
                checkout_url=checkout_url,
                marked_ordered=[
                    SkippedPlacement(dish_id=s.recipe_id, title=dishes[s.recipe_id].title, date=s.date, meal=s.meal)
                    for s in selections],
            )

        @app.post("/api/shopping/cart")
        async def cart(req: ShoppingRequest, household: Household) -> CartResult:
            if not await gateway.is_connected():
                raise KifliNotConnected()
            shopping_plan = await _plan(household, req, refresh=True)
            items = [(line.product_id, line.packs) for line in shopping_plan.lines if line.packs > 0]
            if not items:
                raise HTTPException(400, "nothing_to_order")
            await gateway.add_to_cart(items)
            return CartResult(
                plan=shopping_plan,
                added=[Added(product_id=pid, packs=packs) for pid, packs in items],
                checkout_url=await gateway.checkout_url(),
            )

        # --- Kifli -----------------------------------------------------------------------

        @app.get("/api/kifli/status")
        async def kifli_status() -> dict:
            return {"connected": await gateway.is_connected()}

        @app.get("/api/kifli/search")
        async def kifli_search(q: str = Query(min_length=1)) -> list[KifliProduct]:
            return (await gateway.search(q))[:5]

        @app.get("/api/kifli/products/{product_id}")
        async def kifli_product(product_id: int) -> KifliProduct:
            found = (await gateway.get_products([product_id])).get(product_id)
            if found is None:
                raise HTTPException(404, "product_not_found")
            return found

        @app.get("/api/kifli/login")
        async def kifli_login() -> RedirectResponse:
            if not hasattr(gateway, "login_url"):
                raise HTTPException(501, "login_not_supported")
            url = await gateway.login_url()
            return RedirectResponse(url or FRONTEND_URL, status_code=302)

        @app.get("/api/kifli/callback")
        async def kifli_callback(code: str, state: str | None = None, iss: str | None = None) -> RedirectResponse:
            if not hasattr(gateway, "handle_callback"):
                raise HTTPException(501, "login_not_supported")
            await gateway.handle_callback(code, state, iss)
            return RedirectResponse(FRONTEND_URL, status_code=302)

    return app


def _still_ordered(incoming: PlanEntryIn, stored: PlanEntry | None, default_servings: int) -> bool:
    """A placement stays ordered only when it is sent back as ordered, unchanged in dish, servings and override."""
    if not incoming.ordered or stored is None:
        return False
    same_servings = (incoming.servings or default_servings) == (stored.servings or default_servings)
    return same_servings and incoming.ingredients == stored.ingredients


def _fresh_ingredients(ingredients: list[Ingredient], fresh: dict[int, KifliProduct]) -> list[Ingredient]:
    return [
        i.model_copy(update={"kifli_product": i.kifli_product.model_copy(update={
            "price": fresh[i.kifli_product.product_id].price,
            "in_stock": fresh[i.kifli_product.product_id].in_stock,
        })})
        if i.kifli_product and i.kifli_product.product_id in fresh else i
        for i in ingredients
    ]


def _with_fresh_prices(recipe: Recipe, fresh: dict[int, KifliProduct]) -> Recipe:
    return recipe.model_copy(update={"ingredients": _fresh_ingredients(recipe.ingredients, fresh)})


def _default_app() -> FastAPI:
    database_url = os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL)
    gateway = None
    if kifli_enabled(os.environ):
        from app.kifli.mcp_gateway import McpKifliGateway

        gateway = McpKifliGateway(str(DATA_DIR / "kifli_auth.json"))
    return create_app(database_url, gateway)


app = _default_app()
