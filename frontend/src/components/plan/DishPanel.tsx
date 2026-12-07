import { useState } from "react";
import { Link } from "react-router-dom";
import type { Ingredient, PlanEntry, RecipeSummary, SettingItem } from "../../api/types";
import { OverrideEditor } from "./OverrideEditor";
import { useKifliEnabled } from "../../lib/kifliSwitch";
import { SERVINGS_MAX, stepServings } from "../../lib/picker";

const STEP_BUTTON = "h-10 w-10 text-lg hover:bg-green-50 disabled:opacity-40";

function ServingsStepper({
  entry,
  dish,
  busy,
  onServings,
}: {
  entry: PlanEntry;
  dish: RecipeSummary;
  busy: boolean;
  onServings: (servings: number | null) => void;
}) {
  const n = entry.servings ?? dish.servings;
  const override = entry.servings !== null && entry.servings !== dish.servings;
  return (
    <>
      <div className="mt-3 flex items-center gap-2">
        <span className="text-sm text-gray-800">Adag</span>
        <div role="group" aria-label="Adag" className="ml-auto inline-flex items-center overflow-hidden rounded-lg border border-gray-300">
          <button type="button" aria-label="Kevesebb" disabled={busy || n <= 1} onClick={() => onServings(stepServings(n, -1))} className={STEP_BUTTON}>
            −
          </button>
          <span data-servings className="min-w-8 text-center font-semibold">
            {n}
          </span>
          <button type="button" aria-label="Több" disabled={busy || n >= SERVINGS_MAX} onClick={() => onServings(stepServings(n, 1))} className={STEP_BUTTON}>
            +
          </button>
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        {override ? (
          <>
            {`Csak erre az alkalomra. Az ételnél mentett adag: ${dish.servings}. `}
            <button type="button" disabled={busy} onClick={() => onServings(null)} className="text-green-700 underline disabled:opacity-40">
              Visszaállítás
            </button>
          </>
        ) : (
          "Az ételnél mentett alapértelmezett adag."
        )}
      </p>
    </>
  );
}

function CookChoice({ entry, team, busy, onCook }: { entry: PlanEntry; team: SettingItem[]; busy: boolean; onCook: (cook: string) => void }) {
  const selectedId = entry.cook !== null && team.some((m) => m.id === entry.cook) ? entry.cook : team[0].id;
  return (
    <>
      <p className="mt-3 text-sm text-gray-800">Ki főzi?</p>
      <div role="group" aria-label="Ki főzi?" className="mt-1 flex flex-wrap gap-1.5">
        {team.map((person) => {
          const selected = person.id === selectedId;
          return (
            <button
              key={person.id}
              type="button"
              data-cook={person.id}
              aria-pressed={selected}
              disabled={busy}
              onClick={() => !selected && onCook(person.id)}
              className={`min-h-10 rounded-full border px-3 py-1.5 text-sm font-medium disabled:opacity-60 ${
                selected ? "border-green-700 bg-green-700 text-white" : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
              }`}
            >
              {person.name}
            </button>
          );
        })}
      </div>
    </>
  );
}

// Feature 11 (M2): docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md
function OverrideStatus({ ingredients, busy, onReset }: { ingredients: Ingredient[]; busy: boolean; onReset: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div>
      <p className="mt-2 text-sm text-amber-800">
        {ingredients.length === 0 ? "Módosított hozzávalók ennél az alkalomnál: nincs hozzávaló." : "Módosított hozzávalók ennél az alkalomnál."}
      </p>
      {confirming ? (
        <>
          <p className="mt-1 text-sm text-gray-700">Biztosan visszaállítod? A módosított lista elvész.</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                onReset();
              }}
              className="min-h-10 rounded-md bg-green-700 px-4 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50"
            >
              Igen, visszaállítom
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="min-h-10 rounded-md border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              Mégse
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(true)}
          className="inline-flex min-h-10 items-center text-sm text-green-700 underline disabled:opacity-40"
        >
          Eredeti hozzávalók visszaállítása
        </button>
      )}
    </div>
  );
}

// Feature 10 (M3): docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md
function OrderedStatus({ busy, onClear }: { busy: boolean; onClear: () => void }) {
  return (
    <div>
      <p className="mt-2 text-sm text-green-700">Megrendelve a Kifliről, a következő bevásárlásból kimarad.</p>
      <p className="mt-1 text-xs text-gray-500">Ha az adagot vagy a hozzávalókat módosítod, újra bekerül a bevásárlásba.</p>
      <button type="button" disabled={busy} onClick={onClear} className="inline-flex min-h-10 items-center text-sm text-green-700 underline disabled:opacity-40">
        Megrendelt jelölés törlése
      </button>
    </div>
  );
}

function RemoveButton({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      className="mt-3 w-full border-t border-gray-200 px-2 pb-1 pt-3 text-left text-sm text-red-700 hover:text-red-900"
    >
      Eltávolítás innen
    </button>
  );
}

export function LeftoverPanel({ title, onRemove }: { title: string; onRemove: () => void }) {
  return (
    <>
      <h2 className="break-words text-lg font-bold text-gray-900">{title}</h2>
      <RemoveButton onRemove={onRemove} />
    </>
  );
}

export function DishPanel({
  dishId,
  dishes,
  entry,
  team,
  busy,
  onServings,
  onCook,
  onRemove,
  returnTo,
  editing,
  onEdit,
  onEditDone,
  onSaveIngredients,
  onResetIngredients,
  onClearOrdered,
}: {
  dishId: number;
  dishes: Map<number, RecipeSummary>;
  entry: PlanEntry | undefined;
  team: SettingItem[];
  busy: boolean;
  onServings: (servings: number | null) => void;
  onCook: (cook: string) => void;
  onRemove: () => void;
  returnTo?: string;
  editing: boolean; // the override editor replaces the controls (M2 feature 10)
  onEdit: () => void;
  onEditDone: () => void;
  onSaveIngredients: (list: Ingredient[]) => Promise<void>;
  onResetIngredients: () => void; // clears the override (M2 feature 11)
  onClearOrdered: () => void; // clears the ordered marker (M3 feature 10)
}) {
  const kifli = useKifliEnabled(); // off hides the ordered status (M4 feature 3)
  const dish = dishes.get(dishId);
  if (editing && dish && entry) {
    return (
      <>
        <h2 className="break-words text-lg font-bold text-gray-900">{dish.title}</h2>
        <OverrideEditor dishId={dish.id} override={entry.ingredients ?? null} busy={busy} onSave={onSaveIngredients} onDone={onEditDone} />
      </>
    );
  }
  return (
    <>
      <h2 className="break-words text-lg font-bold text-gray-900">{dish?.title ?? "Ismeretlen étel"}</h2>
      {dish && (
        <Link to={`/etelek/${dish.id}`} state={returnTo ? { from: returnTo } : undefined} className="mt-1 inline-flex min-h-10 items-center text-sm text-green-700 underline">
          Étel szerkesztése
        </Link>
      )}
      {dish && entry && (
        <>
          {kifli && entry.ordered === true && <OrderedStatus busy={busy} onClear={onClearOrdered} />}
          <ServingsStepper entry={entry} dish={dish} busy={busy} onServings={onServings} />
          {team.length >= 2 && <CookChoice entry={entry} team={team} busy={busy} onCook={onCook} />}
          <button
            type="button"
            disabled={busy}
            onClick={onEdit}
            className="mt-3 min-h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-green-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Hozzávalók ennél az alkalomnál
          </button>
          {Array.isArray(entry.ingredients) && <OverrideStatus ingredients={entry.ingredients} busy={busy} onReset={onResetIngredients} />}
        </>
      )}
      <RemoveButton onRemove={onRemove} />
    </>
  );
}
