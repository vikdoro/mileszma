// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md, 07-review-screen.md,
// docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { RangeShoppingPlan } from "../api/types";
import { DishesWithoutIngredients } from "../components/DishesWithoutIngredients";
import { ShoppingPlanView } from "../components/ShoppingPlanView";
import { todayIso, withEnd } from "../lib/dates";
import type { DateRange } from "../lib/dates";
import { planPath, rangeFromSearch } from "../lib/planLink";
import { withPackOverride } from "../lib/review";
import type { PackOverrides } from "../lib/review";
import { defaultShoppingRange, shoppingPath, withFirstDay } from "../lib/shoppingLink";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NO_OVERRIDES: PackOverrides = {};
const LOAD_ERROR = "A bevásárlást nem sikerült betölteni.";

// The latest answer, tagged with the request it belongs to; anything else counts as loading.
type Loaded = { key: string; plan: RangeShoppingPlan } | { key: string; plan: null };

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

  const answer = loaded?.key === requestKey ? loaded : null;
  const plan = answer?.plan ?? null;
  const skipped = plan?.skipped_ordered.length ?? 0;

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
            onChange={(e) => ISO_DATE.test(e.target.value) && setRange(withEnd(range, e.target.value))}
          />
        </label>
      </div>

      {plan && includeOrdered && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-green-50 p-3 text-sm text-green-900">
          <span>A már megrendelt ételek is benne vannak.</span>
          <button type="button" onClick={() => setIncludedFor(null)} className={smallButton}>
            Megrendeltek kihagyása
          </button>
        </div>
      )}
      {plan && !includeOrdered && skipped > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <span>{`${skipped} étel kimaradt, mert már megrendelted.`}</span>
          <button type="button" onClick={() => setIncludedFor(rangeKey)} className={smallButton}>
            Ezeket is beleszámolom
          </button>
        </div>
      )}

      {plan && <DishesWithoutIngredients dishes={plan.dishes_without_ingredients} returnTo={shoppingPath(range)} />}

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
      {plan && (plan.lines.length > 0 || plan.home_items.length > 0) && (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <ShoppingPlanView
            plan={plan}
            packOverrides={packOverrides}
            onPacksChange={(id, n) =>
              setPackState((s) => ({
                key: packKey,
                overrides: withPackOverride(s.key === packKey ? s.overrides : {}, plan, id, n),
              }))
            }
          />
        </div>
      )}
    </div>
  );
}
