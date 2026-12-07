import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { DishPanel, LeftoverPanel } from "../components/plan/DishPanel";
import { DishPicker } from "../components/plan/DishPicker";
import { MealsEditor } from "../components/plan/MealsEditor";
import { Sheet } from "../components/plan/Sheet";
import { TeamEditor } from "../components/plan/TeamEditor";
import type { Ingredient, PlanEntry, PlanSlot, PlanSlotIn, Recipe, RecipeSummary, SettingItem, SettingItemIn } from "../api/types";
import { PRESETS, dayInfo, defaultRange, fromToday, rangeDays, rangeLength, todayIso, withEnd, withPreset, withStart } from "../lib/dates";
import type { DateRange } from "../lib/dates";
import { useKifliEnabled } from "../lib/kifliSwitch";
import { removedAny } from "../lib/listDraft";
import { planPath, rangeFromSearch } from "../lib/planLink";
import { shoppingPath, shoppingRangeFromPlan } from "../lib/shoppingLink";
import { isPlanned, planProgress } from "../lib/progress";
import type { PlanProgress } from "../lib/progress";
import { leftoversLabel, notCookingLabel, notCookingSlot, placementNote, withCook, withIngredients, withLeftover, withPlacement, withServings, withoutLeftover, withoutOrdered, withoutPlacement, withoutUnknownCooks } from "../lib/picker";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOAD_ERROR = "A tervet nem sikerült betölteni.";
const SAVE_ERROR = "A változást nem sikerült menteni.";

type SlotSheet =
  | { kind: "picker"; date: string; meal: SettingItem }
  | { kind: "panel"; date: string; meal: SettingItem; dish: number; editing?: boolean }
  | { kind: "leftover"; date: string; meal: SettingItem; dish: number | null };
type Sheet = SlotSheet | { kind: "meals"; open: number } | { kind: "team"; open: number };

const slotKey = (date: string, meal: string) => `${date}|${meal}`;

const leftoverText = (dish: number | null, dishes: Map<number, RecipeSummary>) =>
  dish === null ? "Maradék" : `Maradék: ${dishes.get(dish)?.title ?? "Ismeretlen étel"}`;

const toSummary = (r: Recipe): RecipeSummary => ({
  id: r.id,
  title: r.title,
  servings: r.servings,
  ingredient_count: r.ingredients.length,
  updated_at: r.updated_at,
  meals: r.meals,
  side: r.side,
});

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
  disabled,
  onOpen,
  onOpenLeftover,
}: {
  entry: PlanEntry;
  dishes: Map<number, RecipeSummary>;
  team: SettingItem[];
  disabled: boolean;
  onOpen: (dish: number) => void;
  onOpenLeftover: (dish: number | null) => void;
}) {
  const kifli = useKifliEnabled(); // M4 feature 3: off hides the ordered marker
  const title = entry.dish === null ? null : (dishes.get(entry.dish)?.title ?? "Ismeretlen étel");
  const base = "inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 break-words rounded-2xl border px-3 py-1 text-left text-sm";

  if (entry.leftover) {
    return (
      <button
        type="button"
        data-kind="leftover"
        disabled={disabled}
        onClick={() => onOpenLeftover(entry.dish)}
        className={`${base} border-dashed border-gray-300 bg-gray-50 italic text-gray-500 enabled:hover:border-gray-400 disabled:opacity-60`}
      >
        {leftoverText(entry.dish, dishes)}
      </button>
    );
  }

  const small = placementNote(entry, entry.dish === null ? undefined : dishes.get(entry.dish)?.servings, team);
  return (
    <button
      type="button"
      data-kind="dish"
      disabled={disabled}
      onClick={() => entry.dish !== null && onOpen(entry.dish)}
      className={`${base} border-gray-200 bg-white text-gray-900 enabled:hover:border-green-700 disabled:opacity-60`}
    >
      <span className="min-w-0 break-words">{title}</span>
      {small && <small className="whitespace-nowrap text-xs text-gray-500">{small}</small>}
      {kifli && entry.ordered === true && (
        <span data-ordered className="whitespace-nowrap text-xs font-medium text-green-700">
          <span aria-hidden="true">✓</span> megrendelve
        </span>
      )}
      {Array.isArray(entry.ingredients) && (
        <span data-override className="whitespace-nowrap text-xs font-medium text-amber-800">
          módosított hozzávalók
        </span>
      )}
    </button>
  );
}

function ProgressSummary({ progress }: { progress: PlanProgress }) {
  const pct = progress.total === 0 ? 0 : (progress.planned / progress.total) * 100;
  return (
    <div className="flex items-center gap-3">
      <div aria-hidden="true" className="hidden h-1.5 w-[120px] flex-none overflow-hidden rounded-full bg-gray-200 sm:block">
        <div className="h-full bg-green-700" style={{ width: `${pct}%` }} />
      </div>
      <p data-testid="plan-summary" className="text-sm text-gray-500">
        <b className="font-bold text-gray-900">{`${progress.planned} / ${progress.total}`}</b>
        {` étkezés megtervezve · ${progress.dishes} különböző étel`}
      </p>
    </div>
  );
}

function DayCard({
  date,
  today,
  meals,
  team,
  dishes,
  slots,
  saving,
  onAdd,
  onOpenEntry,
  onOpenLeftover,
}: {
  date: string;
  today: string;
  meals: SettingItem[];
  team: SettingItem[];
  dishes: Map<number, RecipeSummary>;
  slots: Map<string, PlanSlot>;
  saving: Set<string>;
  onAdd: (date: string, meal: SettingItem) => void;
  onOpenEntry: (date: string, meal: SettingItem, dish: number) => void;
  onOpenLeftover: (date: string, meal: SettingItem, dish: number | null) => void;
}) {
  const info = dayInfo(date, today);
  const planned = meals.filter((m) => isPlanned(slots.get(slotKey(date, m.id)))).length;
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
        const busy = saving.has(slotKey(date, meal.id));
        const empty = !slot || (!slot.not_cooking && !hasEntries);
        return (
          <div
            key={meal.id}
            role="group"
            aria-label={meal.name}
            className="group flex min-h-11 items-start gap-2.5 border-b border-gray-200 py-2 pl-3.5 pr-2 last:border-b-0"
          >
            <span className={`w-[74px] flex-none break-words pt-1 text-[13px] ${empty ? "text-gray-400" : "text-gray-500"}`}>{meal.name}</span>
            <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {slot?.not_cooking ? (
                <span className="pt-0.5 italic text-gray-400">{notCookingLabel(team.length)}</span>
              ) : (
                slot?.entries.map((entry, i) => <EntryChip key={i} entry={entry} dishes={dishes} team={team} disabled={busy} onOpen={(d) => onOpenEntry(date, meal, d)} onOpenLeftover={(d) => onOpenLeftover(date, meal, d)} />,
                )
              )}
            </div>
            <button
              type="button"
              aria-label={`${meal.name}, ${info.monthDay}: étel hozzáadása`}
              disabled={busy}
              onClick={() => onAdd(date, meal)}
              className="h-8 w-8 flex-none rounded-full text-lg leading-none text-green-700 hover:bg-green-50 focus-visible:bg-green-50 disabled:opacity-40 sm:text-gray-400 sm:hover:text-green-700 sm:focus-visible:text-green-700 sm:group-hover:bg-green-50 sm:group-hover:text-green-700"
            >
              +
            </button>
          </div>
        );
      })}
    </section>
  );
}

export function PlanPage({ today: todayProp }: { today?: string } = {}) {
  // Feature 3 (M4): docs/milestones/04-kifli-switch/03-plan-page-without-kifli.md
  const kifli = useKifliEnabled();
  const today = useMemo(() => todayProp ?? todayIso(), [todayProp]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const range = useMemo(() => rangeFromSearch(params) ?? defaultRange(today), [params, today]);
  const setRange = (r: DateRange) => setParams({ tol: r.start, ig: r.end }, { replace: true });
  const [meals, setMeals] = useState<SettingItem[] | null>(null);
  const [team, setTeam] = useState<SettingItem[] | null>(null);
  const [dishes, setDishes] = useState<Map<number, RecipeSummary> | null>(null);
  const [slots, setSlots] = useState<Map<string, PlanSlot>>(() => new Map());
  const [metaError, setMetaError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Set<string>>(() => new Set());
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [settingsSave, setSettingsSave] = useState<{ meals: number | null; team: number | null }>({ meals: null, team: null });
  const opens = useRef(0);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  useEffect(() => {
    let alive = true;
    Promise.all([api.getMeals(), api.getTeam(), api.listRecipes()]).then(
      ([m, t, d]) => {
        if (!alive) return;
        setMeals(m);
        setTeam(t);
        setDishes(new Map(d.map((r) => [r.id, r])));
      },
      () => alive && setMetaError(true),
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
        if (current) setLoadError(false);
        // A response is correct data even when the range has moved on: always merge it.
        setSlots((prev) => {
          const next = new Map(prev);
          for (const [key, slot] of prev) if (slot.date >= start && slot.date <= end) next.delete(key);
          for (const slot of loaded) next.set(slotKey(slot.date, slot.meal), slot);
          return next;
        });
      },
      () => current && setLoadError(true),
    );
    return () => {
      current = false;
    };
  }, [start, end]);

  const ready = meals !== null && team !== null && dishes !== null;
  const progress = useMemo(() => (ready ? planProgress(slots, rangeDays(range), meals) : null), [ready, slots, range, meals]);
  const dishList = useMemo(() => (dishes ? [...dishes.values()] : []), [dishes]);
  const closeSheet = useCallback(() => setSheet(null), []);

  const mark = (key: string, on: boolean) =>
    setSaving((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const store = (key: string, saved: PlanSlot) => {
    setSlots((prev) => {
      const next = new Map(prev);
      if (saved.not_cooking || saved.entries.length > 0) next.set(key, saved);
      else next.delete(key);
      return next;
    });
    setSaveError(null);
  };

  // Writes the slot; the caller owns the slot's saving mark. Resolves to whether it worked.
  async function put(date: string, meal: string, body: PlanSlotIn): Promise<boolean> {
    const key = slotKey(date, meal);
    try {
      store(key, await api.putSlot(date, meal, body));
      return true;
    } catch {
      setSaveError(SAVE_ERROR);
      return false;
    }
  }

  async function save(date: string, meal: string, body: PlanSlotIn) {
    const key = slotKey(date, meal);
    mark(key, true);
    try {
      await put(date, meal, body);
    } finally {
      mark(key, false);
    }
  }

  const choose = (sh: SlotSheet, dish: number) => {
    setSheet(null);
    void save(sh.date, sh.meal.id, withPlacement(slots.get(slotKey(sh.date, sh.meal.id)), dish));
  };
  const remove = (sh: SlotSheet, dish: number) => {
    setSheet(null);
    void save(sh.date, sh.meal.id, withoutPlacement(slots.get(slotKey(sh.date, sh.meal.id)), dish));
  };
  const setServings = (sh: SlotSheet, dish: number, n: number | null) => {
    const d = dishes?.get(dish);
    if (!d) return;
    void save(sh.date, sh.meal.id, withServings(slots.get(slotKey(sh.date, sh.meal.id)), dish, n, d.servings));
  };
  const setCook = (sh: SlotSheet, dish: number, cook: string) =>
    void save(sh.date, sh.meal.id, withCook(slots.get(slotKey(sh.date, sh.meal.id)), dish, cook, team![0].id));
  // Feature 10 (M2): unlike `put`, a failure goes back to the override editor, not to the page alert.
  const saveIngredients = async (sh: SlotSheet, dish: number, list: Ingredient[]) => {
    const key = slotKey(sh.date, sh.meal.id);
    mark(key, true);
    try {
      store(key, await api.putSlot(sh.date, sh.meal.id, withIngredients(slotsRef.current.get(key), dish, list)));
    } finally {
      mark(key, false);
    }
  };
  // Feature 11 (M2): docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md
  const resetIngredients = (sh: SlotSheet, dish: number) =>
    void save(sh.date, sh.meal.id, withIngredients(slots.get(slotKey(sh.date, sh.meal.id)), dish, null));
  // Feature 10 (M3): docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md
  const clearOrdered = (sh: SlotSheet, dish: number) =>
    void save(sh.date, sh.meal.id, withoutOrdered(slots.get(slotKey(sh.date, sh.meal.id)), dish));
  const addLeftover = (sh: SlotSheet, dish: number | null) => {
    setSheet(null);
    void save(sh.date, sh.meal.id, withLeftover(slots.get(slotKey(sh.date, sh.meal.id)), dish));
  };
  const removeLeftover = (sh: SlotSheet, dish: number | null) => {
    setSheet(null);
    void save(sh.date, sh.meal.id, withoutLeftover(slots.get(slotKey(sh.date, sh.meal.id)), dish));
  };
  const setNotCooking = (sh: SlotSheet, on: boolean) => {
    setSheet(null);
    void save(sh.date, sh.meal.id, notCookingSlot(on));
  };
  const create = (sh: SlotSheet, title: string) => {
    setSheet(null);
    navigate("/etelek/uj", { state: { from: planPath(range), title, place: { date: sh.date, meal: sh.meal.id } } });
  };

  // The page owns the settings PUTs, so a save that ends after its sheet was closed still updates the page.
  // `open` is the instance of the sheet that started the save: only that one closes.
  const saveMeals = (open: number) => async (body: SettingItemIn[]): Promise<SettingItem[]> => {
    const before = meals!;
    setSettingsSave((s) => ({ ...s, meals: open }));
    try {
      const saved = await api.saveMeals(body);
      setMeals(saved);
      setSheet((cur) => (cur?.kind === "meals" && cur.open === open ? null : cur));
      if (removedAny(before, saved)) api.listRecipes().then((d) => setDishes(new Map(d.map((r) => [r.id, r]))), () => {});
      return saved;
    } finally {
      setSettingsSave((s) => ({ ...s, meals: null }));
    }
  };

  const saveTeam = (open: number) => async (body: SettingItemIn[]): Promise<SettingItem[]> => {
    const before = team!;
    setSettingsSave((s) => ({ ...s, team: open }));
    try {
      const saved = await api.saveTeam(body);
      setTeam(saved);
      setSheet((cur) => (cur?.kind === "team" && cur.open === open ? null : cur));
      if (removedAny(before, saved)) setSlots((prev) => withoutUnknownCooks(prev, saved));
      return saved;
    } finally {
      setSettingsSave((s) => ({ ...s, team: null }));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Ételek</h1>
        <div className="flex flex-wrap items-center gap-2">
          <RangeBar range={range} today={today} onChange={setRange} />
          {meals !== null && (
            <button
              type="button"
              onClick={() => setSheet({ kind: "meals", open: ++opens.current })}
              className="min-h-10 rounded-full border border-gray-300 bg-white px-3.5 text-sm font-medium text-green-700 hover:bg-gray-50"
            >
              {`Étkezések (${meals.length})`}
            </button>
          )}
          {team !== null && (
            <button
              type="button"
              onClick={() => setSheet({ kind: "team", open: ++opens.current })}
              className="min-h-10 rounded-full border border-gray-300 bg-white px-3.5 text-sm font-medium text-green-700 hover:bg-gray-50"
            >
              {`Csapat (${team.length})`}
            </button>
          )}
          {kifli && (
            <Link
              to={shoppingPath(shoppingRangeFromPlan(range, today))}
              className="inline-flex min-h-10 items-center rounded-full border border-gray-300 bg-white px-3.5 text-sm font-medium text-green-700 hover:bg-gray-50"
            >
              Bevásárlás tervezése
            </Link>
          )}
        </div>
      </div>
      {progress && <ProgressSummary progress={progress} />}
      {(loadError || metaError) && (
        <p role="alert" className="text-sm text-red-600">
          {LOAD_ERROR}
        </p>
      )}
      {saveError && (
        <p role="alert" className="text-sm text-red-600">
          {saveError}
        </p>
      )}
      {!ready && !loadError && !metaError && <p className="text-gray-500">Betöltés…</p>}
      {ready && (
        <div data-testid="plan-days" className="grid grid-cols-[repeat(auto-fill,minmax(310px,1fr))] items-start gap-3.5">
          {rangeDays(range).map((date) => (
            <DayCard
              key={date}
              date={date}
              today={today}
              meals={meals}
              team={team}
              dishes={dishes}
              slots={slots}
              saving={saving}
              onAdd={(d, m) => setSheet({ kind: "picker", date: d, meal: m })}
              onOpenEntry={(d, m, dish) => setSheet({ kind: "panel", date: d, meal: m, dish })}
              onOpenLeftover={(d, m, dish) => setSheet({ kind: "leftover", date: d, meal: m, dish })}
            />
          ))}
        </div>
      )}
      {ready && sheet?.kind === "meals" && (
        <Sheet title="Étkezések" onClose={closeSheet}>
          <MealsEditor meals={meals} save={saveMeals(sheet.open)} waiting={settingsSave.meals !== null && settingsSave.meals !== sheet.open} onCancel={closeSheet} />
        </Sheet>
      )}
      {ready && sheet?.kind === "team" && (
        <Sheet title="Csapat" onClose={closeSheet}>
          <TeamEditor team={team} save={saveTeam(sheet.open)} waiting={settingsSave.team !== null && settingsSave.team !== sheet.open} onCancel={closeSheet} />
        </Sheet>
      )}
      {ready && sheet && sheet.kind !== "meals" && sheet.kind !== "team" && (
        <Sheet
          wide={sheet.kind === "panel" && !!sheet.editing}
          weekday={dayInfo(sheet.date, today).weekday}
          rest={`, ${dayInfo(sheet.date, today).monthDay} · ${sheet.meal.name}`}
          onClose={closeSheet}
        >
          {sheet.kind === "picker" ? (
            <DishPicker
              date={sheet.date}
              meal={sheet.meal}
              dishes={dishList}
              cachedSlots={slots}
              onChoose={(dish) => choose(sheet, dish)}
              onCreate={(title) => create(sheet, title)}
              returnTo={planPath(range)}
              notCookingLabel={notCookingLabel(team.length)}
              onNotCooking={(on) => setNotCooking(sheet, on)}
              mealOrder={meals.map((m) => m.id)}
              leftoversLabel={leftoversLabel(team.length)}
              onLeftover={(d) => addLeftover(sheet, d)}
            />
          ) : sheet.kind === "leftover" ? (
            <LeftoverPanel title={leftoverText(sheet.dish, dishes)} onRemove={() => removeLeftover(sheet, sheet.dish)} />
          ) : (
            <DishPanel
              dishId={sheet.dish}
              dishes={dishes}
              entry={slots.get(slotKey(sheet.date, sheet.meal.id))?.entries.find((e) => !e.leftover && e.dish === sheet.dish)}
              team={team}
              busy={saving.has(slotKey(sheet.date, sheet.meal.id))}
              onServings={(n) => setServings(sheet, sheet.dish, n)}
              onCook={(c) => setCook(sheet, sheet.dish, c)}
              onRemove={() => remove(sheet, sheet.dish)}
              returnTo={planPath(range)}
              editing={!!sheet.editing}
              onEdit={() => setSheet({ ...sheet, editing: true })}
              onEditDone={() =>
                setSheet((cur) =>
                  cur?.kind === "panel" && cur.date === sheet.date && cur.meal.id === sheet.meal.id && cur.dish === sheet.dish
                    ? { ...cur, editing: false }
                    : cur,
                )
              }
              onSaveIngredients={(list) => saveIngredients(sheet, sheet.dish, list)}
              onResetIngredients={() => resetIngredients(sheet, sheet.dish)}
              onClearOrdered={() => clearOrdered(sheet, sheet.dish)}
            />
          )}
        </Sheet>
      )}
    </div>
  );
}
