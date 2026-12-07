// Mirrors the JSON shapes in docs/recipe-cart-app.md.
export interface AppConfig {
  kifli_enabled: boolean;
}

export type BaseUnit = "g" | "ml" | "pcs";
export type Unit = BaseUnit | "dkg" | "kg" | "cl" | "dl" | "l";

export interface Pack {
  amount: number;
  unit: BaseUnit;
}

export interface KifliProduct {
  product_id: number;
  name: string;
  price: number;
  image_url: string | null;
  description: string | null;
  textual_amount: string | null;
  pack: Pack | null;
  in_stock: boolean;
}

export interface Ingredient {
  name: string;
  amount: number | null;
  unit: Unit | null;
  source: "home" | "kifli";
  kifli_product: KifliProduct | null;
}

export interface SettingItem {
  id: string;
  name: string;
}

// An element of the PUT /api/settings/meals (and /team) body: id null for a new item.
export interface SettingItemIn {
  id: string | null;
  name: string;
}

export type Side = "none" | "is_side" | "needs_side";

export interface Recipe {
  id: number;
  title: string;
  servings: number;
  steps: string[];
  notes: string;
  ingredients: Ingredient[];
  meals: string[];
  side: Side;
  updated_at: string;
}

export type RecipeIn = Omit<Recipe, "id" | "updated_at">;

export interface RecipeSummary {
  id: number;
  title: string;
  servings: number;
  ingredient_count: number;
  updated_at: string;
  meals: string[];
  side: Side;
}

// Meal plan shapes, mirroring docs/milestones/01-meal-planner/03-meal-plan-api.md.
export interface PlanEntry {
  leftover: boolean;
  dish: number | null;
  servings: number | null;
  cook: string | null;
  // Placement override for this occasion (M2 feature 10). null or absent = no override; [] is an override.
  ingredients?: Ingredient[] | null;
  // M3 feature 3: part of a cart the app filled. The server keeps it only when sent back unchanged.
  ordered?: boolean;
}

export interface PlanSlot {
  date: string; // YYYY-MM-DD
  meal: string;
  not_cooking: boolean;
  entries: PlanEntry[];
}

// Body of PUT /api/plan/{date}/{meal}: replaces the whole slot.
export interface PlanSlotIn {
  not_cooking: boolean;
  entries: PlanEntry[];
}

export interface ShoppingRequest {
  selections: { recipe_id: number; servings: number }[];
  pack_overrides?: Record<number, number>;
  refresh?: boolean;
}

export type ShoppingWarning = "unknown_pack_size" | "unit_mismatch" | "unavailable";

export interface ShoppingLine {
  product_id: number;
  name: string;
  image_url: string | null;
  price: number;
  textual_amount: string | null;
  pack: Pack | null;
  required: number;
  unit: BaseUnit;
  packs: number;
  leftover: number | null;
  cost: number;
  warnings: ShoppingWarning[];
  uses: { recipe_id: number; recipe_title: string; ingredient_name: string; amount: number; unit: BaseUnit; date?: string | null }[];
}

export interface HomeItem {
  name: string;
  amount: number | null;
  unit: BaseUnit | null;
  recipe_titles: string[];
}

export interface ShoppingPlan {
  lines: ShoppingLine[];
  home_items: HomeItem[];
  total_cost: number;
}

export interface CartResult {
  plan: ShoppingPlan;
  added: { product_id: number; packs: number }[];
  checkout_url: string;
}

// POST /api/shopping/range/plan (docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md).
export interface RangeShoppingRequest {
  start: string; // YYYY-MM-DD, inclusive
  end: string; // YYYY-MM-DD, inclusive
  pack_overrides: Record<number, number>;
  include_ordered: boolean;
  refresh: boolean;
}

export interface DishWithoutIngredients {
  dish_id: number;
  title: string;
  dates: string[];
}

export interface SkippedPlacement {
  dish_id: number;
  title: string;
  date: string;
  meal: string;
}

export interface RangeShoppingPlan extends ShoppingPlan {
  dishes_without_ingredients: DishWithoutIngredients[];
  skipped_ordered: SkippedPlacement[];
}

// POST /api/shopping/range/cart (docs/milestones/03-kifli-order/05-filling-the-cart-from-the-plan.md).
export interface RangeCartRequest {
  start: string; // YYYY-MM-DD, inclusive
  end: string;
  pack_overrides: Record<number, number>;
  include_ordered: boolean;
}

export interface RangeCartResult {
  plan: RangeShoppingPlan; // built with the overrides; names for the added list come from here
  added: { product_id: number; packs: number }[];
  checkout_url: string | null;
  marked_ordered: SkippedPlacement[];
}
