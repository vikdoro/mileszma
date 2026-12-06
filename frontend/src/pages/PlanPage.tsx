import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { PlanEntry, PlanSlot, RecipeSummary, SettingItem } from "../api/types";
import { PRESETS, dayInfo, defaultRange, fromToday, rangeDays, rangeLength, todayIso, withEnd, withPreset, withStart } from "../lib/dates";
import type { DateRange } from "../lib/dates";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOAD_ERROR = "A tervet nem sikerült betölteni.";

const slotKey = (date: string, meal: string) => `${date}|${meal}`;

function RangeBar({
  range,
  today,
  onChange,
}: {
  range: DateRange;
  today: string;
  onChange: (range: DateRange) => void;
}) {
  const days = rangeLength(range);
  const inputClass = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        <input
          type="date"
          aria-label="Első nap"
          className={inputClass}
          value={range.start}
          onChange={(e) => ISO_DATE.test(e.target.value) && onChange(withStart(range, e.target.value))}
        />
        <span className="text-gray-500">–</span>
        <input
          type="date"
          aria-label="Utolsó nap"
          className={inputClass}
          value={range.end}
          min={range.start}
          onChange={(e) => ISO_DATE.test(e.target.value) && onChange(withEnd(range, e.target.value))}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {PRESETS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={days === n}
            onClick={() => onChange(withPreset(range, n))}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
              days === n ? "border-green-700 bg-green-700 text-white" : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
            }`}
          >
            {`${n} nap`}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange(fromToday(range, today))}
          className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-green-700 hover:bg-gray-50"
        >
          Mától
        </button>
      </div>
    </div>
  );
}

function EntryChip({
  entry,
  dishes,
  team,
}: {
  entry: PlanEntry;
  dishes: Map<number, RecipeSummary>;
  team: SettingItem[];
}) {
  const title = entry.dish === null ? null : (dishes.get(entry.dish)?.title ?? "Ismeretlen étel");
  const base = "inline-flex max-w-full items-center gap-2 break-words rounded-full border px-3 py-1 text-left text-sm";

  if (entry.leftover) {
    return (
      <span data-kind="leftover" className={`${base} border-dashed border-gray-300 bg-gray-50 italic text-gray-500`}>
        {title === null ? "Maradék" : `Maradék: ${title}`}
      </span>
    );
  }

  const cook = entry.cook === null ? undefined : team.find((m) => m.id === entry.cook)?.name;
  const small = [entry.servings === null ? null : `${entry.servings} adag`, cook ?? null].filter(Boolean).join(" · ");
  return (
    <span data-kind="dish" className={`${base} border-gray-200 bg-white text-gray-900`}>
      <span className="min-w-0 break-words">{title}</span>
      {small && <small className="whitespace-nowrap text-xs text-gray-500">{small}</small>}
    </span>
  );
}

function DayCard({
  date,
  today,
  meals,
  team,
  dishes,
  slots,
}: {
  date: string;
  today: string;
  meals: SettingItem[];
  team: SettingItem[];
  dishes: Map<number, RecipeSummary>;
  slots: Map<string, PlanSlot>;
}) {
  const info = dayInfo(date, today);
  const planned = meals.filter((m) => {
    const s = slots.get(slotKey(date, m.id));
    return s && (s.not_cooking || s.entries.length > 0);
  }).length;
  const full = planned === meals.length;
  const headerTint = info.isToday ? "bg-[#e7f2e5]" : info.isWeekend ? "bg-[#fafaf6]" : "bg-white";

  return (
    <section
      aria-label={`${info.title}, ${info.monthDay}`}
      aria-current={info.isToday ? "date" : undefined}
      className="overflow-hidden rounded-lg border border-gray-200 bg-white"
    >
      <header className={`flex items-baseline gap-2 border-b border-gray-200 px-3.5 py-2.5 ${headerTint}`}>
        <span className="font-bold capitalize text-gray-900">{info.title}</span>
        <span className="text-sm text-gray-500">{info.monthDay}</span>
        <span className={`ml-auto text-sm ${full ? "font-semibold text-green-700" : "text-gray-500"}`}>{`${planned}/${meals.length}`}</span>
      </header>
      {meals.map((meal) => {
        const slot = slots.get(slotKey(date, meal.id));
        const hasEntries = !!slot && slot.entries.length > 0;
        const empty = !slot || (!slot.not_cooking && !hasEntries);
        return (
          <div
            key={meal.id}
            role="group"
            aria-label={meal.name}
            className="flex min-h-11 items-start gap-2.5 border-b border-gray-200 py-2 pl-3.5 pr-2 last:border-b-0"
          >
            <span className={`w-[74px] flex-none break-words pt-1 text-[13px] ${empty ? "text-gray-400" : "text-gray-500"}`}>{meal.name}</span>
            <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {slot?.not_cooking ? (
                <span className="pt-0.5 italic text-gray-400">{team.length >= 2 ? "Nem főzünk" : "Nem főzök"}</span>
              ) : (
                slot?.entries.map((entry, i) => <EntryChip key={i} entry={entry} dishes={dishes} team={team} />)
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function PlanPage({ today: todayProp }: { today?: string } = {}) {
  const today = useMemo(() => todayProp ?? todayIso(), [todayProp]);
  const [range, setRange] = useState<DateRange>(() => defaultRange(today));
  const [meals, setMeals] = useState<SettingItem[] | null>(null);
  const [team, setTeam] = useState<SettingItem[] | null>(null);
  const [dishes, setDishes] = useState<Map<number, RecipeSummary> | null>(null);
  const [slots, setSlots] = useState<Map<string, PlanSlot>>(() => new Map());
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.getMeals(), api.getTeam(), api.listRecipes()]).then(
      ([m, t, d]) => {
        if (!alive) return;
        setMeals(m);
        setTeam(t);
        setDishes(new Map(d.map((r) => [r.id, r])));
      },
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
  }, []);

  const { start, end } = range;
  useEffect(() => {
    let current = true;
    api.getPlan(start, end).then(
      (loaded) => {
        // A response is correct data even when the range has moved on: always merge it.
        setSlots((prev) => {
          const next = new Map(prev);
          for (const [key, slot] of prev) if (slot.date >= start && slot.date <= end) next.delete(key);
          for (const slot of loaded) next.set(slotKey(slot.date, slot.meal), slot);
          return next;
        });
      },
      () => current && setError(true),
    );
    return () => {
      current = false;
    };
  }, [start, end]);

  const ready = meals !== null && team !== null && dishes !== null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Étkezésterv</h1>
        <RangeBar range={range} today={today} onChange={setRange} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {LOAD_ERROR}
        </p>
      )}
      {!ready && !error && <p className="text-gray-500">Betöltés…</p>}
      {ready && (
        <div data-testid="plan-days" className="grid grid-cols-[repeat(auto-fill,minmax(310px,1fr))] items-start gap-3.5">
          {rangeDays(range).map((date) => (
            <DayCard key={date} date={date} today={today} meals={meals} team={team} dishes={dishes} slots={slots} />
          ))}
        </div>
      )}
    </div>
  );
}
