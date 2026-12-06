// Spec: docs/milestones/02-dishes-and-ingredients/05-responsive-dish-editor-layout.md
import type { Unit } from "../../api/types";
import { unitLabel } from "../../lib/format";
import { type IngredientDraft, UNITS, draftLabel } from "../../lib/ingredientDraft";
import { ProductCard } from "./ProductCard";
import { ProductPicker } from "./ProductPicker";

export interface IngredientRowProps {
  draft: IngredientDraft;
  index: number;
  onChange: (next: IngredientDraft) => void;
  onRemove: () => void;
}

const FIELD = "min-h-10 rounded-md border border-gray-300 px-2.5 text-base";

export function IngredientRow({ draft, index, onChange, onRemove }: IngredientRowProps) {
  const label = draftLabel(draft, index);
  return (
    <li className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
      {/* Phone: name + remove on line 1, amount/unit/source on line 2. From sm: one line. DOM order is the tab order. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <input
          aria-label={`Hozzávaló neve (${index + 1}.)`}
          placeholder="Hozzávaló"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          className={`${FIELD} col-start-1 row-start-1 w-full min-w-0`}
        />
        <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <input
            inputMode="decimal"
            aria-label={`Mennyiség: ${label}`}
            placeholder="Mennyiség"
            value={draft.amount}
            onChange={(e) => onChange({ ...draft, amount: e.target.value })}
            className={`${FIELD} w-24 min-w-0`}
          />
          <select
            aria-label={`Mértékegység: ${label}`}
            value={draft.unit}
            onChange={(e) => onChange({ ...draft, unit: e.target.value as Unit | "" })}
            className={`${FIELD} bg-white`}
          >
            <option value="">—</option>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {unitLabel(u)}
              </option>
            ))}
          </select>
          <div role="group" aria-label={`Forrás: ${label}`} className="flex overflow-hidden rounded-md border border-gray-300 text-sm">
            {(["home", "kifli"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={draft.source === s}
                onClick={() => onChange({ ...draft, source: s })}
                className={`min-h-10 px-3 ${draft.source === s ? "bg-green-600 text-white" : "bg-white text-gray-700 hover:bg-gray-50"}`}
              >
                {s === "home" ? "Otthon" : "Kifli"}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Eltávolítás: ${label}`}
          className="col-start-2 row-start-1 min-h-10 px-2 text-sm text-gray-500 hover:text-red-600 sm:col-start-3"
        >
          Eltávolítás
        </button>
      </div>
      {draft.source === "kifli" &&
        (draft.kifli_product ? (
          <ProductCard product={draft.kifli_product} onClear={() => onChange({ ...draft, kifli_product: null })} />
        ) : (
          <ProductPicker label={label} onPick={(p) => onChange({ ...draft, kifli_product: p })} />
        ))}
    </li>
  );
}
