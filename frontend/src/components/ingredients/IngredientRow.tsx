// Spec: docs/milestones/02-dishes-and-ingredients/05-responsive-dish-editor-layout.md
// With Kifli off: no source choice, product card or search; the draft keeps its link (docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md).
import { useEffect, useRef, useState } from "react";
import type { KifliProduct, Unit } from "../../api/types";
import { unitLabel } from "../../lib/format";
import { type IngredientDraft, UNITS, draftLabel } from "../../lib/ingredientDraft";
import { useKifliEnabled } from "../../lib/kifliSwitch";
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
  const kifli = useKifliEnabled();
  const label = draftLabel(draft, index);
  // UI state only: the old product stays in the draft while the search is open.
  const [changing, setChanging] = useState(false);
  // Focus moves only after a user action: search box (opened by change/remove) or the card's "Másik termék" (after pick/cancel).
  const [focusSearch, setFocusSearch] = useState(false);
  const focusCard = useRef(false);
  const rowRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!focusCard.current) return;
    const button = rowRef.current?.querySelector<HTMLElement>('[data-product-action="change"]');
    if (button) {
      focusCard.current = false;
      button.focus();
    }
  });

  function pick(p: KifliProduct) {
    onChange({ ...draft, kifli_product: p });
    setChanging(false);
    setFocusSearch(false);
    focusCard.current = true;
  }

  return (
    <li ref={rowRef} className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
      {/* Phone: name + remove on line 1, amount/unit/source (source only with Kifli on) on line 2. From sm: one line. DOM order is the tab order. */}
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
          {kifli && (
            <div role="group" aria-label={`Forrás: ${label}`} className="flex overflow-hidden rounded-md border border-gray-300 text-sm">
              {(["home", "kifli"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={draft.source === s}
                  onClick={() => {
                    if (s === "home") {
                      setChanging(false);
                      setFocusSearch(false);
                    }
                    onChange({ ...draft, source: s });
                  }}
                  className={`min-h-10 px-3 ${draft.source === s ? "bg-green-600 text-white" : "bg-white text-gray-700 hover:bg-gray-50"}`}
                >
                  {s === "home" ? "Otthon" : "Kifli"}
                </button>
              ))}
            </div>
          )}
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
      {kifli && draft.source === "kifli" && draft.kifli_product && (
        <ProductCard
          product={draft.kifli_product}
          label={label}
          onChange={
            changing
              ? undefined
              : () => {
                  setChanging(true);
                  setFocusSearch(true);
                }
          }
          onRemove={
            changing
              ? undefined
              : () => {
                  setFocusSearch(true);
                  onChange({ ...draft, kifli_product: null });
                }
          }
        />
      )}
      {kifli && draft.source === "kifli" && (!draft.kifli_product || changing) && (
        <ProductPicker
          label={label}
          onPick={pick}
          autoFocus={focusSearch}
          onCancel={
            draft.kifli_product
              ? () => {
                  setChanging(false);
                  setFocusSearch(false);
                  focusCard.current = true;
                }
              : undefined
          }
        />
      )}
    </li>
  );
}
