import { useEffect, useMemo, useRef, useState } from "react";
import type { PlanSlot, RecipeSummary, SettingItem } from "../../api/types";
import { leftoverReason, normalizeTitle, recentDishes } from "../../lib/picker";

const itemClass = "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-gray-900 enabled:hover:bg-green-50 disabled:text-gray-500";
const headClass = "mx-1.5 mb-1 mt-2 flex items-center text-[11px] uppercase tracking-wide text-gray-500";
const emptyClass = "px-2 py-2.5 text-sm text-gray-500";

function Title({ title }: { title: string }) {
  return <span className="min-w-0 break-words">{title}</span>;
}

const byTitle = (a: RecipeSummary, b: RecipeSummary) => a.title.localeCompare(b.title, "hu") || a.id - b.id;

export function LeftoverPicker({
  date,
  meal,
  mealOrder,
  dishes,
  plan,
  slot,
  onChoose,
  onBack,
}: {
  date: string;
  meal: SettingItem;
  mealOrder: string[];
  dishes: RecipeSummary[];
  plan: PlanSlot[] | null;
  slot: PlanSlot | undefined;
  onChoose: (dish: number | null) => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (window.matchMedia?.("(min-width: 640px)").matches) searchRef.current?.focus();
  }, []);

  const recent = useMemo(() => (plan === null ? [] : recentDishes(plan, { date, meal: meal.id }, mealOrder)), [plan, date, meal.id, mealOrder]);
  const held = useMemo(() => new Set(slot?.entries.filter((e) => e.leftover).map((e) => e.dish)), [slot]);
  const noneHeld = held.has(null);

  const q = normalizeTitle(query);
  const searching = q !== "";
  const matches = (d: RecipeSummary) => normalizeTitle(d.title).includes(q);
  const byId = useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes]);
  const recentShown = recent.flatMap((r) => {
    const d = byId.get(r.dish);
    return d && matches(d) ? [{ dish: d, days: r.days }] : [];
  });
  const recentIds = new Set(recent.map((r) => r.dish));
  const others = searching && plan !== null ? dishes.filter((d) => !recentIds.has(d.id) && matches(d)).sort(byTitle) : [];
  const recentEmpty = plan !== null && recent.every((r) => !byId.has(r.dish));

  const button = (d: RecipeSummary, days?: number) => (
    <button key={d.id} type="button" data-leftover={d.id} disabled={held.has(d.id)} onClick={() => onChoose(d.id)} className={itemClass}>
      <Title title={d.title} />
      {days !== undefined && <span className="ml-auto pl-2 text-xs text-gray-500">{leftoverReason(days)}</span>}
      {held.has(d.id) && <span className="ml-auto text-green-700">✓</span>}
    </button>
  );

  return (
    <>
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          aria-label="Vissza"
          onClick={onBack}
          className="h-8 w-8 flex-none rounded-full bg-gray-100 text-base leading-none text-gray-600 hover:bg-gray-200"
        >
          ←
        </button>
        <h2 className="text-base font-bold text-gray-900">Maradék</h2>
      </div>
      <button type="button" data-leftover-none disabled={noneHeld} onClick={() => onChoose(null)} className={itemClass}>
        Maradék, étel nélkül
      </button>
      <input
        ref={searchRef}
        type="search"
        aria-label="Maradék keresése"
        placeholder="Melyik étel maradéka?"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const first = [...recentShown.map((r) => r.dish), ...others].find((d) => !held.has(d.id));
          if (first) onChoose(first.id);
        }}
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 sm:text-sm"
      />
      <div className="mt-1 max-h-[40vh] overflow-y-auto">
        {plan === null ? (
          <div role="group" aria-label="Az elmúlt 7 nap">
            <div className={headClass}>Az elmúlt 7 nap</div>
            <p className={emptyClass}>Betöltés…</p>
          </div>
        ) : recentEmpty && !searching ? (
          <p className={emptyClass}>Az elmúlt 7 napban nem volt tervezett étel.</p>
        ) : (
          recentShown.length > 0 && (
            <div role="group" aria-label="Az elmúlt 7 nap">
              <div className={headClass}>Az elmúlt 7 nap</div>
              {recentShown.map((r) => button(r.dish, r.days))}
            </div>
          )
        )}
        {others.length > 0 && (
          <div role="group" aria-label="Minden más">
            <div className={headClass}>Minden más</div>
            {others.map((d) => button(d))}
          </div>
        )}
        {searching && plan !== null && recentShown.length === 0 && others.length === 0 && <p className={emptyClass}>Nincs ilyen mentett étel.</p>}
      </div>
    </>
  );
}
