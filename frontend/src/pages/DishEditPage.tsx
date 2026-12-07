import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ApiError, api, errorMessage } from "../api/client";
import { IngredientRow } from "../components/ingredients/IngredientRow";
import type { RecipeIn, SettingItem, Side } from "../api/types";
import { type IngredientDraft, emptyDraft, fromDraft, ingredientsError, toDraft } from "../lib/ingredientDraft";
import { dishInUseDates, dishInUseText } from "../lib/dishDelete";
import { useKifliEnabled } from "../lib/kifliSwitch";
import { backTarget } from "../lib/planLink";
import { DEFAULT_SERVINGS, withPlacement } from "../lib/picker";

const PILL =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 has-[:checked]:border-green-600 has-[:checked]:bg-green-50";

const SIDE_OPTIONS: { value: Side; label: string }[] = [
  { value: "none", label: "Egyik sem" },
  { value: "is_side", label: "Ez egy köret" },
  { value: "needs_side", label: "Köret kell mellé" },
];

function MealsField({
  options,
  failed,
  selected,
  onToggle,
}: {
  options: SettingItem[] | null;
  failed: boolean;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  const anyTicked = options !== null && options.some((m) => selected.includes(m.id));
  return (
    <fieldset className="space-y-2">
      <legend className="text-base font-medium text-gray-900">Étkezések</legend>
      <p className="text-sm text-gray-500">Melyik étkezésekhez illik? Ha egyiket sem jelölöd be, mindegyikhez.</p>
      {failed ? (
        <p className="text-sm text-red-600">Az étkezéseket nem sikerült betölteni.</p>
      ) : options === null ? (
        <p className="text-sm text-gray-500">Betöltés…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {options.map((m) => (
              <label key={m.id} className={PILL}>
                <input type="checkbox" checked={selected.includes(m.id)} onChange={() => onToggle(m.id)} />
                {m.name}
              </label>
            ))}
          </div>
          {!anyTicked && <p className="text-sm text-gray-500">Minden étkezéshez illik.</p>}
        </>
      )}
    </fieldset>
  );
}

function SideField({ value, onChange }: { value: Side; onChange: (s: Side) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-base font-medium text-gray-900">Köret</legend>
      <div className="flex flex-wrap gap-2">
        {SIDE_OPTIONS.map((o) => (
          <label key={o.value} className={PILL}>
            <input type="radio" name="side" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function DishEditPage() {
  const { id } = useParams();
  const recipeId = id ? Number(id) : null;
  const navigate = useNavigate();
  const location = useLocation();
  const back = backTarget(location.state);
  const kifli = useKifliEnabled();

  const [title, setTitle] = useState(() => {
    const t = recipeId === null && typeof location.state === "object" && location.state !== null ? (location.state as { title?: unknown }).title : undefined;
    return typeof t === "string" ? t : "";
  });
  const [servings, setServings] = useState(String(DEFAULT_SERVINGS));
  const [steps, setSteps] = useState("");
  const [notes, setNotes] = useState("");
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([emptyDraft()]);
  const [meals, setMeals] = useState<string[]>([]);
  const [side, setSide] = useState<Side>("none");
  const [mealOptions, setMealOptions] = useState<SettingItem[] | null>(null);
  const [mealsFailed, setMealsFailed] = useState(false);
  const [loading, setLoading] = useState(recipeId !== null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (recipeId === null) return;
    api.getRecipe(recipeId).then(
      (r) => {
        setTitle(r.title);
        setServings(String(r.servings));
        setSteps(r.steps.join("\n"));
        setNotes(r.notes);
        setIngredients(r.ingredients.map(toDraft));
        setMeals(r.meals);
        setSide(r.side);
        setLoading(false);
      },
      (e) => {
        setError(errorMessage(e));
        setLoading(false);
      },
    );
  }, [recipeId]);

  useEffect(() => {
    api.getMeals().then(setMealOptions, () => setMealsFailed(true));
  }, []);

  function toggleMeal(mealId: string) {
    setMeals((list) => (list.includes(mealId) ? list.filter((m) => m !== mealId) : [...list, mealId]));
  }

  function updateIngredient(key: number, d: IngredientDraft) {
    setIngredients((list) => list.map((i) => (i.key === key ? d : i)));
  }

  function validate(): string | null {
    if (!title.trim()) return "Adj nevet az ételnek.";
    if (!(Number.parseInt(servings, 10) >= 1)) return "Az adagszám legalább 1 legyen.";
    return ingredientsError(ingredients, kifli);
  }

  // Started from the planner popup: put the new dish into that slot. The dish is already saved, so a failure here is not reported as a failed save.
  async function placeInSlot(dish: number) {
    const place = (location.state as { place?: { date?: unknown; meal?: unknown } } | null)?.place;
    if (!place || typeof place.date !== "string" || typeof place.meal !== "string") return;
    try {
      const slots = await api.getPlan(place.date, place.date);
      await api.putSlot(place.date, place.meal, withPlacement(slots.find((s) => s.meal === place.meal), dish));
    } catch {
      /* the dish exists; it can be placed from the popup */
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (deleting) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    const body: RecipeIn = {
      title: title.trim(),
      servings: Number.parseInt(servings, 10),
      steps: steps.split("\n").map((s) => s.trim()).filter(Boolean),
      notes,
      ingredients: ingredients.map(fromDraft),
      // In the meals setting's order; ids no longer in the setting are dropped. Unloaded: keep as loaded.
      meals: mealOptions ? mealOptions.filter((m) => meals.includes(m.id)).map((m) => m.id) : meals,
      side,
    };
    setSaving(true);
    setError(null);
    try {
      if (recipeId === null) {
        const created = await api.createRecipe(body);
        await placeInSlot(created.id);
      } else await api.updateRecipe(recipeId, body);
      navigate(back.to);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (recipeId === null || deleting || saving) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteRecipe(recipeId);
      if (alive.current) navigate(back.to);
    } catch (err) {
      if (!alive.current) return;
      if (err instanceof ApiError && err.status === 404) {
        navigate(back.to);
        return;
      }
      const dates = dishInUseDates(err);
      setError(dates ? dishInUseText(dates) : errorMessage(err));
      setConfirmDelete(false);
    } finally {
      if (alive.current) setDeleting(false);
    }
  }

  if (loading) return <p className="text-gray-500">Betöltés…</p>;

  const FIELD = "mt-1 block min-h-10 w-full rounded-md border border-gray-300 px-3 py-2 text-base";
  const HEADING = "text-lg font-semibold text-gray-900";

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl space-y-6 lg:max-w-none">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">{recipeId === null ? "Új étel" : "Étel szerkesztése"}</h1>
        <Link to={back.to} className="inline-flex min-h-10 items-center text-sm text-gray-600 underline">
          {back.label}
        </Link>
      </div>

      <div className="space-y-6 lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0">
        <div className="space-y-6">
          <section aria-labelledby="dish-basics" className="space-y-3">
            <h2 id="dish-basics" className={HEADING}>
              Alapadatok
            </h2>
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem] lg:grid-cols-1">
              <label className="block text-sm font-medium text-gray-700">
                Név
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={FIELD} />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                Adag
                <input type="number" min={1} value={servings} onChange={(e) => setServings(e.target.value)} className={FIELD} />
              </label>
            </div>
          </section>

          <section aria-labelledby="dish-meals" className="space-y-4">
            <h2 id="dish-meals" className={HEADING}>
              Étkezések és köret
            </h2>
            <MealsField options={mealOptions} failed={mealsFailed} selected={meals} onToggle={toggleMeal} />
            <SideField value={side} onChange={setSide} />
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="dish-ingredients" className="space-y-3">
            <h2 id="dish-ingredients" className={HEADING}>
              Hozzávalók
            </h2>
            <ul className="space-y-3">
              {ingredients.map((d, index) => (
                <IngredientRow
                  key={d.key}
                  draft={d}
                  index={index}
                  onChange={(next) => updateIngredient(d.key, next)}
                  onRemove={() => setIngredients((list) => list.filter((i) => i.key !== d.key))}
                />
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setIngredients((list) => [...list, emptyDraft()])}
              className="min-h-10 w-full rounded-md border border-dashed border-gray-400 px-4 text-sm text-gray-700 hover:bg-gray-50 sm:w-auto"
            >
              Hozzávaló hozzáadása
            </button>
          </section>

          <section aria-labelledby="dish-steps" className="space-y-4">
            <h2 id="dish-steps" className={HEADING}>
              Elkészítés és megjegyzés
            </h2>
            <label className="block text-sm font-medium text-gray-700">
              Elkészítés (soronként egy lépés)
              <textarea value={steps} onChange={(e) => setSteps(e.target.value)} rows={6} className={FIELD} />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              Megjegyzés
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={FIELD} />
            </label>
          </section>
        </div>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-gray-200 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:-mx-6 sm:px-6">
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || deleting}
            className={`min-h-10 rounded-md bg-green-700 px-4 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50 sm:w-auto ${confirmDelete ? "" : "w-full"}`}
          >
            Mentés
          </button>
          {recipeId !== null &&
            (confirmDelete ? (
              <>
                <span className="text-sm text-gray-700">Biztosan törlöd?</span>
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={saving || deleting}
                  className="min-h-10 rounded-md bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Igen, törlöm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                  className="inline-flex min-h-10 items-center text-sm text-gray-600 underline disabled:opacity-50"
                >
                  Mégse
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={saving}
                className="min-h-10 rounded-md border border-red-300 px-4 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Törlés
              </button>
            ))}
        </div>
      </div>
    </form>
  );
}
