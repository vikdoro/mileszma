// Ingredient list of one placement, edited for that occasion only.
// Spec: docs/milestones/02-dishes-and-ingredients/10-ingredient-override-for-one-occasion.md
// Feature 11 (M2): an unchanged save sends nothing (docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md).
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../api/client";
import type { Ingredient } from "../../api/types";
import { type IngredientDraft, emptyDraft, fromDraft, ingredientsError, sameIngredients, toDraft } from "../../lib/ingredientDraft";
import { useKifliEnabled } from "../../lib/kifliSwitch";
import { IngredientRow } from "../ingredients/IngredientRow";

const TITLE = "Hozzávalók ennél az alkalomnál";
const LOAD_ERROR = "A hozzávalókat nem sikerült betölteni.";

export function OverrideEditor({
  dishId,
  override,
  busy,
  onSave,
  onDone,
}: {
  dishId: number;
  override: Ingredient[] | null; // entry.ingredients ?? null
  busy: boolean; // the slot's saving mark
  onSave: (ingredients: Ingredient[]) => Promise<void>; // resolves on success, rejects with the API error
  onDone: () => void; // leave edit mode (after a successful save, or Mégse)
}) {
  // The starting list is read once, when the editor opens.
  const [drafts, setDrafts] = useState<IngredientDraft[] | null>(() => (override ? override.map(toDraft) : null));
  // The list the editor opened with (feature 11), to tell an unchanged save from a real one.
  const start = useRef<Ingredient[] | null>(drafts ? drafts.map(fromDraft) : null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  // Only picks the validation wording (docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md).
  const kifli = useKifliEnabled();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (override) return;
    api.getRecipe(dishId).then(
      (r) => {
        if (!alive.current) return;
        const initial = r.ingredients.map(toDraft);
        start.current = initial.map(fromDraft);
        setDrafts(initial);
      },
      () => alive.current && setLoadFailed(true),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one fetch per opening
  }, []);

  async function save() {
    if (busy || !drafts) return;
    if (start.current && sameIngredients(drafts.map(fromDraft), start.current)) {
      onDone();
      return;
    }
    const problem = ingredientsError(drafts, kifli);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    try {
      await onSave(drafts.map(fromDraft));
    } catch (err) {
      if (alive.current) setError(errorMessage(err));
      return;
    }
    if (alive.current) onDone();
  }

  const cancel = (
    <button
      type="button"
      onClick={onDone}
      className="min-h-10 rounded-md border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
    >
      Mégse
    </button>
  );

  return (
    <section aria-labelledby="override-heading" className="mt-3">
      <h3 id="override-heading" className="text-base font-semibold text-gray-900">
        {TITLE}
      </h3>
      <p className="mt-1 text-sm text-gray-500">Csak erre az alkalomra változik, az étel hozzávalói maradnak.</p>
      {loadFailed ? (
        <>
          <p className="mt-3 text-sm text-red-600">{LOAD_ERROR}</p>
          <div className="sticky bottom-0 mt-3 bg-white py-2">{cancel}</div>
        </>
      ) : drafts === null ? (
        <p className="mt-3 text-gray-500">Betöltés…</p>
      ) : (
        <fieldset disabled={busy} className="mt-3 min-w-0">
          {drafts.length === 0 && <p className="text-sm text-gray-500">Nincs hozzávaló.</p>}
          <ul className="space-y-3">
            {drafts.map((d, index) => (
              <IngredientRow
                key={d.key}
                draft={d}
                index={index}
                onChange={(next) => setDrafts((list) => list && list.map((i) => (i.key === d.key ? next : i)))}
                onRemove={() => setDrafts((list) => list && list.filter((i) => i.key !== d.key))}
              />
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setDrafts((list) => list && [...list, emptyDraft()])}
            className="mt-3 min-h-10 w-full rounded-md border border-dashed border-gray-400 px-4 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 sm:w-auto"
          >
            Hozzávaló hozzáadása
          </button>
          <div className="sticky bottom-0 mt-3 space-y-2 bg-white py-2">
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void save()}
                className="min-h-10 rounded-md bg-green-700 px-4 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50"
              >
                Mentés ennél az alkalomnál
              </button>
              {cancel}
            </div>
          </div>
        </fieldset>
      )}
    </section>
  );
}
