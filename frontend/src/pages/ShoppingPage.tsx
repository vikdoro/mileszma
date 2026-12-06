import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "../api/client";
import type { CartResult, RecipeSummary, ShoppingPlan, ShoppingRequest } from "../api/types";
import { ShoppingPlanView } from "../components/ShoppingPlanView";

interface Choice {
  selected: boolean;
  servings: string;
}

// Mirrors the backend planner for a pack override, so editing packs doesn't call Kifli again.
function applyPacks(plan: ShoppingPlan, productId: number, packs: number): ShoppingPlan {
  const lines = plan.lines.map((l) => {
    if (l.product_id !== productId) return l;
    const leftover = l.pack && l.leftover !== null ? Math.round((packs * l.pack.amount - l.required) * 100) / 100 : null;
    return { ...l, packs, leftover, cost: Math.round(packs * l.price * 100) / 100 };
  });
  return { ...plan, lines, total_cost: Math.round(lines.reduce((sum, l) => sum + l.cost, 0) * 100) / 100 };
}

export function ShoppingPage() {
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [overrides, setOverrides] = useState<Record<number, number>>({});
  const [plan, setPlan] = useState<ShoppingPlan | null>(null);
  const [cart, setCart] = useState<CartResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listRecipes().then(
      (rs) => {
        setRecipes(rs);
        setChoices(Object.fromEntries(rs.map((r) => [r.id, { selected: false, servings: String(r.servings) }])));
      },
      (e) => setError(errorMessage(e)),
    );
  }, []);

  function updateChoice(id: number, change: Partial<Choice>) {
    setChoices((c) => ({ ...c, [id]: { ...c[id], ...change } }));
    setPlan(null);
    setCart(null);
    setOverrides({});
  }

  function request(): ShoppingRequest | null {
    const selections = recipes
      .filter((r) => choices[r.id]?.selected)
      .map((r) => ({ recipe_id: r.id, servings: Number.parseInt(choices[r.id].servings, 10) }));
    if (selections.length === 0) {
      setError("Válassz legalább egy ételt.");
      return null;
    }
    if (selections.some((s) => !(s.servings >= 1))) {
      setError("Az adagszám legalább 1 legyen.");
      return null;
    }
    return { selections, pack_overrides: overrides };
  }

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function planShopping() {
    const req = request();
    if (!req) return;
    setCart(null);
    const result = await run(() => api.planShopping({ ...req, refresh: true }));
    if (result) setPlan(result);
  }

  async function addToCart() {
    const req = request();
    if (!req) return;
    const result = await run(() => api.addToCart(req));
    if (result) {
      setCart(result);
      setPlan(result.plan);
    }
  }

  function changePacks(productId: number, packs: number) {
    setOverrides((o) => ({ ...o, [productId]: packs }));
    setPlan((p) => (p ? applyPacks(p, productId, packs) : p));
    setCart(null);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Bevásárlás</h1>
        <Link to="/etelek" className="text-sm text-gray-600 underline">
          Vissza az ételekhez
        </Link>
      </div>

      {recipes.length === 0 ? (
        <p className="text-gray-500">Még nincs étel.</p>
      ) : (
        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {recipes.map((r) => {
            const choice = choices[r.id];
            if (!choice) return null;
            return (
              <li key={r.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={choice.selected}
                    onChange={(e) => updateChoice(r.id, { selected: e.target.checked })}
                    className="size-4"
                  />
                  <span className="font-medium text-gray-900">{r.title}</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-600">
                  Adag
                  <input
                    type="number"
                    min={1}
                    aria-label={`Adag: ${r.title}`}
                    value={choice.servings}
                    onChange={(e) => updateChoice(r.id, { servings: e.target.value })}
                    className="w-20 rounded-md border border-gray-300 px-2 py-1 text-right"
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={() => void planShopping()}
        disabled={busy}
        className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
      >
        Tervezés
      </button>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {plan && (
        <div className="space-y-6 rounded-lg border border-gray-200 bg-white p-4">
          <ShoppingPlanView plan={plan} onPacksChange={changePacks} />
          <button
            type="button"
            onClick={() => void addToCart()}
            disabled={busy}
            className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
          >
            Hozzáadás a Kifli kosárhoz
          </button>
          {cart && (
            <div className="rounded-md bg-green-50 p-4 text-sm text-green-900">
              <p>{cart.added.length} termék a Kifli kosaradba került.</p>
              <a href={cart.checkout_url} target="_blank" rel="noreferrer" className="font-medium underline">
                Tovább a Kifli pénztárhoz
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
