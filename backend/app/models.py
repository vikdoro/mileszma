"""API and domain shapes. See docs/recipe-cart-app.md for validation rules."""

import datetime as dt
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from app.units import is_known_unit

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
IngredientName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


Side = Literal["none", "is_side", "needs_side"]

SettingName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class Pack(BaseModel):
    amount: float
    unit: Literal["g", "ml", "pcs"]


class KifliProduct(BaseModel):
    product_id: int
    name: str
    price: float
    image_url: str | None = None
    description: str | None = None
    textual_amount: str | None = None
    pack: Pack | None = None
    in_stock: bool = True


class Ingredient(BaseModel):
    name: IngredientName
    amount: float | None = Field(default=None, gt=0)
    unit: str | None = None
    source: Literal["home", "kifli"]
    kifli_product: KifliProduct | None = None

    @field_validator("unit")
    @classmethod
    def _known_unit(cls, unit: str | None) -> str | None:
        if unit is not None and not is_known_unit(unit):
            raise ValueError(f"unknown unit: {unit!r}")
        return unit

    @model_validator(mode="after")
    def _consistent(self) -> "Ingredient":
        if (self.amount is None) != (self.unit is None):
            raise ValueError("amount and unit must be set together")
        if self.source == "kifli":
            if self.kifli_product is None:
                raise ValueError("kifli ingredients need a kifli_product")
            if self.amount is None:
                raise ValueError("kifli ingredients need an amount")
        else:
            self.kifli_product = None
        return self


class RecipeIn(BaseModel):
    title: Title
    servings: int = Field(ge=1)
    steps: list[str] = Field(default_factory=list)
    notes: str = ""
    ingredients: list[Ingredient] = Field(default_factory=list)
    meals: list[str] = Field(default_factory=list)
    side: Side = "none"


class Recipe(RecipeIn):
    id: int
    updated_at: str


class RecipeSummary(BaseModel):
    id: int
    title: str
    servings: int
    ingredient_count: int
    updated_at: str
    meals: list[str]
    side: Side


class SettingItemIn(BaseModel):
    id: str | None = None
    name: SettingName


class SettingItem(BaseModel):
    id: str
    name: str


SettingItemsIn = Annotated[list[SettingItemIn], Field(min_length=1)]


class PlanEntryIn(BaseModel):
    leftover: bool = False
    dish: int | None = None
    servings: int | None = Field(default=None, ge=1)
    cook: str | None = None
    ingredients: list[Ingredient] | None = None
    ordered: bool = False

    @model_validator(mode="after")
    def _consistent(self) -> "PlanEntryIn":
        if self.leftover:
            if self.servings is not None or self.cook is not None or self.ingredients is not None:
                raise ValueError("leftovers entries have no servings, cook or ingredients")
            if self.ordered:
                raise ValueError("leftovers entries can't be ordered")
        elif self.dish is None:
            raise ValueError("placements need a dish")
        return self


class PlanEntry(BaseModel):
    leftover: bool
    dish: int | None
    servings: int | None
    cook: str | None
    ingredients: list[Ingredient] | None = None
    ordered: bool = False


class PlanSlotIn(BaseModel):
    not_cooking: bool = False
    entries: list[PlanEntryIn] = Field(default_factory=list)

    @model_validator(mode="after")
    def _either(self) -> "PlanSlotIn":
        if self.not_cooking and self.entries:
            raise ValueError("a not-cooking slot has no entries")
        return self


class PlanSlot(BaseModel):
    date: dt.date
    meal: str
    not_cooking: bool
    entries: list[PlanEntry]


class ShoppingSelection(BaseModel):
    recipe_id: int
    servings: int = Field(ge=1)
    ingredients: list[Ingredient] | None = None
    date: dt.date | None = None
    meal: str | None = None  # set by selections_from_slots; hand-picked requests may omit it


class ShoppingRequest(BaseModel):
    selections: list[ShoppingSelection] = Field(default_factory=list)
    pack_overrides: dict[int, int] = Field(default_factory=dict)
    refresh: bool = False


class RangeShoppingRequest(BaseModel):
    start: dt.date
    end: dt.date
    pack_overrides: dict[int, int] = Field(default_factory=dict)
    refresh: bool = False
    include_ordered: bool = False


class RangeCartRequest(BaseModel):
    start: dt.date
    end: dt.date
    pack_overrides: dict[int, int] = Field(default_factory=dict)
    include_ordered: bool = False


class Use(BaseModel):
    recipe_id: int
    recipe_title: str
    ingredient_name: str
    amount: float
    unit: str
    date: dt.date | None = None


class ShoppingLine(BaseModel):
    product_id: int
    name: str
    image_url: str | None
    price: float
    textual_amount: str | None
    pack: Pack | None
    required: float
    unit: str
    packs: int
    leftover: float | None
    cost: float
    warnings: list[str]
    uses: list[Use]


class HomeItem(BaseModel):
    name: str
    amount: float | None
    unit: str | None
    recipe_titles: list[str]


class ShoppingPlan(BaseModel):
    lines: list[ShoppingLine]
    home_items: list[HomeItem]
    total_cost: float


class DishWithoutIngredients(BaseModel):
    dish_id: int
    title: str
    dates: list[dt.date]


class SkippedPlacement(BaseModel):
    dish_id: int
    title: str
    date: dt.date
    meal: str


class RangeShoppingPlan(ShoppingPlan):
    dishes_without_ingredients: list[DishWithoutIngredients]
    skipped_ordered: list[SkippedPlacement]
