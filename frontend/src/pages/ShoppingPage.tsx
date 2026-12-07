// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md, 07-review-screen.md,
// docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md,
// docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, api, isKifliNotConnected } from "../api/client";
import type { RangeCartResult, RangeShoppingPlan } from "../api/types";
import { CartBar } from "../components/CartBar";
import { CartDone } from "../components/CartDone";
import { DishesWithoutIngredients } from "../components/DishesWithoutIngredients";
import { ShoppingPlanView } from "../components/ShoppingPlanView";
import { todayIso, withEnd } from "../lib/dates";
import type { DateRange } from "../lib/dates";
import { planPath, rangeFromSearch } from "../lib/planLink";
import { applyPacks, withPackOverride } from "../lib/review";
import type { PackOverrides } from "../lib/review";
import { defaultShoppingRange, shoppingPath, withFirstDay } from "../lib/shoppingLink";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NO_OVERRIDES: PackOverrides = {};
const LOAD_ERROR = "A bevásárlást nem sikerült betölteni.";

// The latest answer, tagged with the request it belongs to; anything else counts as loading.
type Loaded = { key: string; plan: RangeShoppingPlan } | { key: string; plan: null };

// The cart request's state, tagged with the plan's request key like the pack overrides.
type Cart = { kind: "idle" | "busy" | "notConnected" | "nothing" | "failed" } | { kind: "done"; result: RangeCartResult };
const IDLE: Cart = { kind: "idle" };

const inputClass = "min-h-10 w-full rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-900";
const smallButton = "min-h-10 rounded-full border border-gray-300 bg-white px-3.5 text-sm font-medium text-green-700 hover:bg-gray-50";

export function ShoppingPage({ today: todayProp }: { today?: string } = {}) {
  const today = useMemo(() => todayProp ?? todayIso(), [todayProp]);
  const [params, setParams] = useSearchParams();
  const range = useMemo(() => rangeFromSearch(params) ?? defaultShoppingRange(today), [params, today]);
  const { start, end } = range;
  const setRange = (r: DateRange) => setParams({ tol: r.start, ig: r.end }, { replace: true });

  // The include choice belongs to the range it was made for, so a date change resets it without a second request.
  const rangeKey = `${start}|${end}`;
  const [includedFor, setIncludedFor] = useState<string | null>(null);
  const includeOrdered = includedFor === rangeKey;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const requestKey = `${rangeKey}|${includeOrdered}|${attempt}`;

  useEffect(() => {
    let current = true;
    api.planRange({ start, end, pack_overrides: {}, include_ordered: includeOrdered, refresh: true }).then(
      (plan) => current && setLoaded({ key: requestKey, plan }),
      () => current && setLoaded({ key: requestKey, plan: null }),
    );
    return () => {
      current = false;
    };
  }, [start, end, includeOrdered, requestKey]);

  // Hand-picked pack counts belong to one plan: another range or include choice starts over (nothing is sent yet).
  const packKey = `${rangeKey}|${includeOrdered}`;
  const [packState, setPackState] = useState<{ key: string; overrides: PackOverrides }>({ key: packKey, overrides: {} });
  if (packState.key !== packKey) setPackState({ key: packKey, overrides: {} });
  const packOverrides = packState.key === packKey ? packState.overrides : NO_OVERRIDES;

  // The cart answer belongs to the plan it was sent for: another range, include choice or reload clears it.
  const [cartState, setCartState] = useState<{ key: string; cart: Cart }>({ key: requestKey, cart: IDLE });
  if (cartState.key !== requestKey) setCartState({ key: requestKey, cart: IDLE });
  const cart = cartState.key === requestKey ? cartState.cart : IDLE;
  const inFlight = useRef(false);
  const busy = cart.kind === "busy";
  const done = cart.kind === "done";

  const answer = loaded?.key === requestKey ? loaded : null;
  const plan = answer?.plan ?? null;
  const skipped = plan?.skipped_ordered.length ?? 0;

  const shown = plan ? applyPacks(plan, packOverrides) : null;
  const showBar = !!plan && !!shown && plan.lines.length > 0 && !done;
  const allZero = !!shown && shown.lines.every((l) => l.packs === 0);

  const fillCart = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const sentKey = requestKey;
    const settle = (next: Cart) => setCartState((s) => (s.key === sentKey ? { key: sentKey, cart: next } : s));
    settle({ kind: "busy" });
    api.rangeCart({ start, end, pack_overrides: packOverrides, include_ordered: includeOrdered }).then(
      (result) => settle({ kind: "done", result }),
      (err: unknown) => {
        if (isKifliNotConnected(err)) settle({ kind: "notConnected" });
        else if (err instanceof ApiError && err.status === 400 && err.detail === "nothing_to_order") settle({ kind: "nothing" });
        else settle({ kind: "failed" });
      },
    ).finally(() => {
      inFlight.current = false;
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-gray-900">Bevásárlás</h1>
        <Link to={planPath(range)} className="inline-flex min-h-10 items-center text-sm text-gray-600 underline">
          Vissza a tervhez
        </Link>
      </div>

      <div className="grid max-w-md grid-cols-2 gap-3">
        <label className="block text-sm font-medium text-gray-700">
          Első nap
          <input
            type="date"
            className={`mt-1 ${inputClass}`}
            value={start}
            disabled={busy}
            onChange={(e) => ISO_DATE.test(e.target.value) && setRange(withFirstDay(range, e.target.value))}
          />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Utolsó nap
          <input
            type="date"
            className={`mt-1 ${inputClass}`}
            value={end}
            min={start}
            disabled={busy}
            onChange={(e) => ISO_DATE.test(e.target.value) && setRange(withEnd(range, e.target.value))}
          />
        </label>
      </div>

      {plan && !done && includeOrdered && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-green-50 p-3 text-sm text-green-900">
          <span>A már megrendelt ételek is benne vannak.</span>
          <button type="button" onClick={() => setIncludedFor(null)} className={smallButton}>
            Megrendeltek kihagyása
          </button>
        </div>
      )}
      {plan && !done && !includeOrdered && skipped > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <span>{`${skipped} étel kimaradt, mert már megrendelted.`}</span>
          <button type="button" onClick={() => setIncludedFor(rangeKey)} className={smallButton}>
            Ezeket is beleszámolom
          </button>
        </div>
      )}

      {plan && !done && <DishesWithoutIngredients dishes={plan.dishes_without_ingredients} returnTo={shoppingPath(range)} />}

      {!answer && <p className="text-gray-500">Betöltés…</p>}
      {answer && !plan && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-red-600">
            {LOAD_ERROR}
          </p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={smallButton}>
            Újrapróbálom
          </button>
        </div>
      )}
      {plan && plan.lines.length === 0 && plan.home_items.length === 0 && (
        <p className="text-gray-500">Ezekre a napokra nincs mit venni.</p>
      )}
      {plan && !done && (plan.lines.length > 0 || plan.home_items.length > 0) && (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <ShoppingPlanView
            plan={plan}
            packOverrides={packOverrides}
            showTotal={!showBar}
            onPacksChange={(id, n) =>
              setPackState((s) => ({
                key: packKey,
                overrides: withPackOverride(s.key === packKey ? s.overrides : {}, plan, id, n),
              }))
            }
          />
        </div>
      )}
      {cart.kind === "done" && <CartDone result={cart.result} />}

      {showBar && shown && (
        <CartBar
          total={shown.total_cost}
          busy={busy}
          allZero={allZero}
          feedback={cart.kind === "idle" || cart.kind === "busy" ? "none" : cart.kind}
          onAddToCart={fillCart}
          onReload={() => setAttempt((n) => n + 1)}
        />
      )}
    </div>
  );
}
