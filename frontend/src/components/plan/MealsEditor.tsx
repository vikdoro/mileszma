import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import type { SettingItem } from "../../api/types";
import { addMeal, blockedMeals, blockedText, draftError, draftFrom, moveMeal, removeMeal, restoreBlocked, toBody } from "../../lib/mealsDraft";
import type { DraftMeal } from "../../lib/mealsDraft";

const IN_USE_ERROR = "Nem mentettem: a tervben használt étkezést nem lehet törölni.";
const SAVE_ERROR = "Az étkezéseket nem sikerült menteni.";

const ICON_BUTTON = "h-10 w-10 flex-none rounded-md border border-gray-300 bg-white text-base leading-none text-gray-800 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white";

// The meals sheet: edits a draft of the meals list and saves it with one PUT.
export function MealsEditor({
  meals,
  onSaved,
  onCancel,
}: {
  meals: SettingItem[];
  onSaved: (saved: SettingItem[], removedAny: boolean) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<DraftMeal[]>(() => draftFrom(meals));
  const [message, setMessage] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Map<string, string>>(() => new Map());
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  const focusKey = useRef<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (focusKey.current === null) return;
    inputs.current.get(focusKey.current)?.focus();
    focusKey.current = null;
  }, [draft]);

  const rename = (key: string, name: string) => setDraft((d) => d.map((m) => (m.key === key ? { ...m, name } : m)));

  const add = () => {
    const next = addMeal(draft);
    focusKey.current = next[next.length - 1].key;
    setDraft(next);
  };

  const remove = (index: number) => {
    const id = draft[index].id;
    setDraft(removeMeal(draft, index));
    if (id !== null) {
      setReasons((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const save = async () => {
    if (saving) return;
    setMessage(null);
    setReasons(new Map());
    const invalid = draftError(draft);
    if (invalid) {
      setMessage(invalid);
      return;
    }
    setSaving(true);
    try {
      const saved = await api.saveMeals(toBody(draft));
      onSaved(
        saved,
        meals.some((m) => !saved.some((s) => s.id === m.id)),
      );
    } catch (err) {
      if (!alive.current) return;
      const blocked = blockedMeals(err);
      if (blocked) {
        setDraft((d) => restoreBlocked(d, meals, blocked));
        setReasons(new Map(blocked.map((b) => [b.id, blockedText(b.dates)])));
        setMessage(IN_USE_ERROR);
      } else {
        setMessage(SAVE_ERROR);
      }
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  return (
    <>
      <p className="mb-3 text-[13px] text-gray-500">Hányszor eszel egy nap, és hogy hívod őket.</p>
      <ul className="space-y-2">
        {draft.map((meal, i) => {
          const label = meal.name.trim() || `${i + 1}. étkezés`;
          const reason = meal.id === null ? undefined : reasons.get(meal.id);
          return (
            <li key={meal.key}>
              <div className="flex items-center gap-1.5">
                <input
                  ref={(el) => {
                    if (el) inputs.current.set(meal.key, el);
                    else inputs.current.delete(meal.key);
                  }}
                  type="text"
                  aria-label={`Étkezés neve (${i + 1}.)`}
                  placeholder="Új étkezés"
                  maxLength={100}
                  value={meal.name}
                  onChange={(e) => rename(meal.key, e.target.value)}
                  className="min-h-10 min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-gray-900"
                />
                <button type="button" aria-label={`Feljebb: ${label}`} disabled={i === 0} onClick={() => setDraft(moveMeal(draft, i, -1))} className={ICON_BUTTON}>
                  ↑
                </button>
                <button type="button" aria-label={`Lejjebb: ${label}`} disabled={i === draft.length - 1} onClick={() => setDraft(moveMeal(draft, i, 1))} className={ICON_BUTTON}>
                  ↓
                </button>
                <button type="button" aria-label={`Törlés: ${label}`} disabled={draft.length === 1} onClick={() => remove(i)} className={`${ICON_BUTTON} text-red-700`}>
                  ×
                </button>
              </div>
              {reason && <p className="mt-1 text-xs text-gray-500">{reason}</p>}
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={add} className="mt-2 min-h-10 rounded-md px-2 text-sm font-medium text-green-700 hover:bg-green-50">
        + Új étkezés
      </button>
      {message && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {message}
        </p>
      )}
      <div className="mt-3 flex items-center gap-2 border-t border-gray-200 pt-3">
        <span className="flex-1" />
        <button type="button" onClick={onCancel} className="min-h-10 rounded-md border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50">
          Mégse
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="min-h-10 rounded-md bg-green-700 px-4 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-60"
        >
          {saving ? "Mentés…" : "Mentés"}
        </button>
      </div>
    </>
  );
}
