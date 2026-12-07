import { useState } from "react";
import type React from "react";
import type { ShoppingLine, ShoppingPlan, ShoppingWarning } from "../api/types";
import { formatHuf, formatQuantity } from "../lib/format";
import { kifliProductUrl, packLabel } from "../lib/kifli";
import { MAX_PACKS, applyPacks, groupUses, parsePacks, usesText } from "../lib/review";
import type { PackOverrides } from "../lib/review";

export interface ShoppingPlanViewProps {
  plan: ShoppingPlan;
  packOverrides?: PackOverrides;
  onPacksChange?: (productId: number, packs: number) => void;
  /** false hides the Összesen row (the shopping page shows the total in its cart bar). */
  showTotal?: boolean;
}

const WARNINGS: Record<ShoppingWarning, string> = {
  unknown_pack_size: "Ismeretlen kiszerelés",
  unit_mismatch: "A mértékegység nem illik a kiszereléshez",
  unavailable: "Jelenleg nem kapható",
};

function leftoverText(line: ShoppingLine): string | null {
  if (line.leftover === null) return null;
  if (line.leftover > 0) return `Marad: ${formatQuantity(line.leftover, line.unit)}`;
  if (line.leftover === 0) return "Nem marad belőle";
  return `Hiányzik: ${formatQuantity(-line.leftover, line.unit)}`;
}

const stepButton =
  "flex size-10 items-center justify-center rounded-full border border-gray-300 bg-white text-lg font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white";

function LineCard({ line, suggested, onPacksChange }: { line: ShoppingLine; suggested: number; onPacksChange?: ShoppingPlanViewProps["onPacksChange"] }) {
  const [draft, setDraft] = useState<string | null>(null);
  const leftover = leftoverText(line);
  const pack = packLabel(line);
  const dishes = groupUses(line.uses);
  const skipped = line.packs === 0;
  return (
    <li
      aria-label={line.name}
      className={`flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-3 ${skipped ? "opacity-60" : ""}`}
    >
      <div className="flex gap-3">
        {line.image_url ? (
          <img src={line.image_url} alt={line.name} className="size-16 shrink-0 rounded-lg object-contain bg-white" />
        ) : (
          <div className="size-16 shrink-0 rounded-lg bg-gray-100" />
        )}
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium text-gray-900">{line.name}</p>
          {pack && <p className="text-sm text-gray-500">{pack}</p>}
          <a
            href={kifliProductUrl(line.product_id)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center text-sm font-medium text-green-700 underline"
          >
            Megnézem a Kiflin
          </a>
        </div>
      </div>

      <div className="space-y-1 text-sm">
        <p className="text-gray-700">{`Szükséges: ${formatQuantity(line.required, line.unit)}`}</p>
        {leftover && <p className={line.leftover! < 0 ? "text-red-600" : "text-gray-500"}>{leftover}</p>}
        {line.warnings.map((w) => (
          <p key={w} className="text-amber-700">
            {WARNINGS[w] ?? w}
          </p>
        ))}
        {dishes.length > 0 && (
          <ul aria-label={`Ételek: ${line.name}`} className="text-gray-500">
            {dishes.map((d) => (
              <li key={d.recipeId}>{usesText(d)}</li>
            ))}
          </ul>
        )}
        {skipped && <p className="text-gray-700">Nem kerül a kosárba.</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            {onPacksChange && (
              <button
                type="button"
                aria-label={`Eggyel kevesebb: ${line.name}`}
                disabled={line.packs <= 0}
                onClick={() => onPacksChange(line.product_id, line.packs - 1)}
                className={stepButton}
              >
                −
              </button>
            )}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_PACKS}
              step={1}
              aria-label={`Csomagok száma: ${line.name}`}
              value={draft ?? line.packs}
              readOnly={!onPacksChange}
              onChange={(e) => {
                const text = e.target.value;
                const packs = parsePacks(text);
                setDraft(packs === null ? text : null);
                if (packs !== null) onPacksChange?.(line.product_id, packs);
              }}
              onBlur={() => setDraft(null)}
              className="min-h-10 w-14 rounded-md border border-gray-300 px-1 text-center"
            />
            {onPacksChange && (
              <button
                type="button"
                aria-label={`Eggyel több: ${line.name}`}
                disabled={line.packs >= MAX_PACKS}
                onClick={() => onPacksChange(line.product_id, line.packs + 1)}
                className={stepButton}
              >
                +
              </button>
            )}
            <span className="text-sm text-gray-700">csomag</span>
          </div>
          {line.packs !== suggested && <p className="mt-1 text-sm text-gray-500">{`Javasolt: ${suggested} csomag`}</p>}
        </div>
        <p className="font-medium text-gray-900">{formatHuf(line.cost)}</p>
      </div>
    </li>
  );
}

const NO_OVERRIDES: PackOverrides = {};

export function ShoppingPlanView({ plan, packOverrides = NO_OVERRIDES, onPacksChange, showTotal = true }: ShoppingPlanViewProps): React.ReactNode {
  const shown = applyPacks(plan, packOverrides);
  const suggested = new Map(plan.lines.map((l) => [l.product_id, l.packs]));
  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-lg font-semibold text-gray-900">Rendelés a Kifliről</h2>
        {plan.lines.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">Nincs mit rendelni.</p>
        ) : (
          <ul className="mt-2 grid gap-3 lg:grid-cols-2">
            {shown.lines.map((line) => (
              <LineCard key={line.product_id} line={line} suggested={suggested.get(line.product_id)!} onPacksChange={onPacksChange} />
            ))}
          </ul>
        )}
      </section>

      {plan.home_items.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900">Otthon megvan</h2>
          <ul aria-label="Otthon megvan" className="mt-2 divide-y divide-gray-100">
            {plan.home_items.map((item) => (
              <li key={`${item.name}|${item.unit}`} className="py-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-gray-900">{item.name}</span>
                  <span className="text-gray-500">
                    {item.amount === null || item.unit === null ? "ízlés szerint" : formatQuantity(item.amount, item.unit)}
                  </span>
                </div>
                {item.recipe_titles.length > 0 && <p className="text-gray-500">{item.recipe_titles.join(", ")}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {showTotal && (
        <div className="flex justify-between border-t border-gray-300 pt-4 text-lg font-semibold">
          <span>Összesen</span>
          <span>{formatHuf(shown.total_cost)}</span>
        </div>
      )}
    </div>
  );
}
