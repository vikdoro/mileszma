import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import type { PlanSlot, RecipeSummary, SettingItem } from "../../api/types";
import { addDays } from "../../lib/dates";
import { LeftoverPicker } from "./LeftoverPicker";
import { matchDishes, newDishTitle } from "../../lib/picker";
import { SUGGEST_PAGE_SIZE, suggest, suggestionPage, suggestionReason } from "../../lib/suggest";
import type { Suggestion } from "../../lib/suggest";

const HISTORY_DAYS = 60;

const slotKey = (date: string, meal: string) => `${date}|${meal}`;
const itemClass = "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-gray-900 enabled:hover:bg-green-50 disabled:text-gray-500";
const newDishClass = itemClass.replace("text-gray-900", "text-green-700");
const footClass = "mt-1.5 block min-h-10 w-full border-t border-gray-200 px-2 pb-1 pt-2.5 text-left text-sm text-gray-500 hover:text-gray-900";
const headClass = "mx-1.5 mb-1 mt-2 flex items-center text-[11px] uppercase tracking-wide text-gray-500";

// The slot's plan around the target date: the history response with cached (freshest) slots swapped in.
function withCache(history: PlanSlot[], cache: Map<string, PlanSlot>): PlanSlot[] {
  return history.map((s) => cache.get(slotKey(s.date, s.meal)) ?? s);
}

function Title({ title }: { title: string }) {
  return <span className="min-w-0 break-words">{title}</span>;
}

export function DishPicker({
  date,
  meal,
  dishes,
  cachedSlots,
  onChoose,
  onCreate,
  returnTo,
  notCookingLabel,
  onNotCooking,
  mealOrder,
  leftoversLabel,
  onLeftover,
}: {
  date: string;
  meal: SettingItem;
  dishes: RecipeSummary[];
  cachedSlots: Map<string, PlanSlot>;
  onChoose: (dishId: number) => void;
  onCreate: (title: string) => void;
  returnTo?: string;
  notCookingLabel: string;
  onNotCooking: (on: boolean) => void;
  mealOrder: string[];
  leftoversLabel: string;
  onLeftover: (dish: number | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [plan, setPlan] = useState<PlanSlot[] | null>(null);
  const [view, setView] = useState<"dishes" | "leftovers">("dishes");
  const cacheRef = useRef(cachedSlots);
  cacheRef.current = cachedSlots;
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api.getPlan(addDays(date, -HISTORY_DAYS), addDays(date, HISTORY_DAYS)).then(
      (history) => alive && setPlan(withCache(history, cacheRef.current)),
      () => alive && setPlan([...cacheRef.current.values()]),
    );
    return () => {
      alive = false;
    };
    // Loaded once per opening; the plan (and the pool derived from it) stays fixed while the picker is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Derived from the loaded plan only, so it stays fixed while the picker is open.
  const pool = useMemo<Suggestion<RecipeSummary>[] | null>(
    () => (plan === null ? null : suggest(dishes, plan, { date, meal: meal.id })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan],
  );

  useEffect(() => {
    if (window.matchMedia?.("(min-width: 640px)").matches) searchRef.current?.focus();
  }, []);

  const placed = useMemo(
    () => new Set(cachedSlots.get(slotKey(date, meal.id))?.entries.filter((e) => !e.leftover).map((e) => e.dish)),
    [cachedSlots, date, meal.id],
  );
  const notCooking = !!cachedSlots.get(slotKey(date, meal.id))?.not_cooking;
  const { fit, rest } = useMemo(() => matchDishes(dishes, query, meal.id), [dishes, query, meal.id]);
  const newTitle = useMemo(() => newDishTitle(dishes, query), [dishes, query]);
  const searching = query.trim() !== "";
  const headings = fit.length > 0 && rest.length > 0;

  const result = (d: RecipeSummary) => (
    <button key={d.id} type="button" data-result={d.id} disabled={placed.has(d.id)} onClick={() => onChoose(d.id)} className={itemClass}>
      <Title title={d.title} />
      {placed.has(d.id) && <span className="ml-auto text-green-700">✓</span>}
    </button>
  );

  if (view === "leftovers") {
    return (
      <LeftoverPicker
        date={date}
        meal={meal}
        mealOrder={mealOrder}
        dishes={dishes}
        plan={plan}
        slot={cachedSlots.get(slotKey(date, meal.id))}
        onChoose={onLeftover}
        onBack={() => setView("dishes")}
      />
    );
  }

  return (
    <>
      {!searching && (
        <div role="group" aria-label="Javaslatok" className="mb-2 rounded-xl bg-[#e7f2e5] px-1 pb-1 pt-0.5">
          <div className={headClass}>
            Javaslat · rég nem volt
            {pool !== null && pool.length > SUGGEST_PAGE_SIZE && (
              <button
                type="button"
                aria-label="Keverés"
                onClick={() => setPage((p) => p + 1)}
                className="ml-auto min-h-8 rounded-full border border-gray-200 bg-white px-3 text-xs normal-case tracking-normal text-gray-900 hover:border-green-700 hover:bg-green-50"
              >
                ↻ Keverés
              </button>
            )}
          </div>
          {pool === null ? (
            <p className="px-2 py-1.5 text-sm text-gray-500">Betöltés…</p>
          ) : (
            suggestionPage(pool, page).map((s) => (
              <button
                key={s.dish.id}
                type="button"
                data-suggestion={s.dish.id}
                onClick={() => onChoose(s.dish.id)}
                className={`${itemClass} enabled:hover:bg-[#d5e8d2]`}
              >
                <Title title={s.dish.title} />
                <span className="ml-auto pl-2 text-xs text-gray-500">{suggestionReason(s.offset)}</span>
              </button>
            ))
          )}
        </div>
      )}
      <input
        ref={searchRef}
        type="search"
        aria-label="Étel keresése"
        placeholder="Keresés a mentett ételek között…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const first = [...fit, ...rest].find((d) => !placed.has(d.id));
          if (first) onChoose(first.id);
          else if (fit.length + rest.length === 0 && newTitle) onCreate(newTitle);
        }}
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 sm:text-sm"
      />
      <div role="group" aria-label="Összes étel" className="mt-1 max-h-[40vh] overflow-y-auto">
        {headings && <div className={headClass}>Ide illik</div>}
        {fit.map(result)}
        {headings && <div className={headClass}>Minden más</div>}
        {rest.map(result)}
        {fit.length === 0 && rest.length === 0 && newTitle === null && <p className="px-2 py-2.5 text-sm text-gray-500">Nincs ilyen mentett étel.</p>}
        {!searching && (
          <Link
            to="/etelek/uj"
            state={returnTo ? { from: returnTo, place: { date, meal: meal.id } } : undefined}
            data-new-dish-start
            className={`${newDishClass} ${fit.length + rest.length > 0 ? "border-t border-gray-200" : ""}`}
          >
            <span aria-hidden="true">+</span>
            <Title title="Új étel" />
          </Link>
        )}
        {newTitle !== null && (
          <button
            type="button"
            data-new-dish
            onClick={() => onCreate(newTitle)}
            className={`${newDishClass} ${fit.length + rest.length > 0 ? "border-t border-gray-200" : ""}`}
          >
            <span aria-hidden="true">+</span>
            <Title title={`Új étel: „${newTitle}”`} />
          </button>
        )}
      </div>
      <button type="button" data-leftovers onClick={() => setView("leftovers")} className={footClass}>
        {leftoversLabel}
      </button>
      {notCooking ? (
        <button type="button" data-cooking onClick={() => onNotCooking(false)} className={footClass}>
          Mégis tervezek ide
        </button>
      ) : (
        <button type="button" data-not-cooking onClick={() => onNotCooking(true)} className={footClass}>
          {notCookingLabel} <span className="text-gray-400">(házon kívül, maradék…)</span>
        </button>
      )}
    </>
  );
}
