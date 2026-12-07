import type {
  AppConfig,
  KifliProduct,
  PlanSlot,
  PlanSlotIn,
  RangeCartRequest,
  RangeCartResult,
  RangeShoppingPlan,
  RangeShoppingRequest,
  Recipe,
  RecipeIn,
  RecipeSummary,
  SettingItem,
  SettingItemIn,
} from "./types";

const BASE = "/api";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(typeof detail === "string" ? detail : `Request failed (${status})`);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.detail ?? res.statusText);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const loginUrl = `${BASE}/kifli/login`;

export const api = {
  getConfig: () => request<AppConfig>("GET", "/config"),
  listRecipes: () => request<RecipeSummary[]>("GET", "/recipes"),
  getRecipe: (id: number) => request<Recipe>("GET", `/recipes/${id}`),
  createRecipe: (recipe: RecipeIn) => request<Recipe>("POST", "/recipes", recipe),
  updateRecipe: (id: number, recipe: RecipeIn) => request<Recipe>("PUT", `/recipes/${id}`, recipe),
  deleteRecipe: (id: number) => request<void>("DELETE", `/recipes/${id}`),
  getMeals: () => request<SettingItem[]>("GET", "/settings/meals"),
  saveMeals: (items: SettingItemIn[]) => request<SettingItem[]>("PUT", "/settings/meals", items),
  saveTeam: (items: SettingItemIn[]) => request<SettingItem[]>("PUT", "/settings/team", items),
  getTeam: () => request<SettingItem[]>("GET", "/settings/team"),
  getPlan: (start: string, end: string) => request<PlanSlot[]>("GET", `/plan?start=${start}&end=${end}`),
  putSlot: (date: string, meal: string, slot: PlanSlotIn) =>
    request<PlanSlot>("PUT", `/plan/${date}/${encodeURIComponent(meal)}`, slot),

  planRange: (req: RangeShoppingRequest) => request<RangeShoppingPlan>("POST", "/shopping/range/plan", req),
  rangeCart: (req: RangeCartRequest) => request<RangeCartResult>("POST", "/shopping/range/cart", req),

  kifliStatus: () => request<{ connected: boolean }>("GET", "/kifli/status"),
  searchKifli: (q: string) => request<KifliProduct[]>("GET", `/kifli/search?q=${encodeURIComponent(q)}`),
  getKifliProduct: (id: number) => request<KifliProduct>("GET", `/kifli/products/${id}`),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.detail === "kifli_not_connected") return "A Kifli nincs csatlakoztatva. Csatlakoztasd az Ételek oldalon.";
    if (err.detail === "nothing_to_order") return "Nincs mit rendelni: minden tételnél 0 csomag van.";
    if (err.status === 422) return "Néhány mező hibás. Ellenőrizd a neveket, a mennyiségeket és a mértékegységeket.";
    if (err.status === 404) return "Nem található.";
    return `A kérés nem sikerült (${err.status}).`;
  }
  if (err instanceof TypeError) return "A szerver nem érhető el.";
  return err instanceof Error ? err.message : String(err);
}

export function isKifliNotConnected(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.detail === "kifli_not_connected";
}
