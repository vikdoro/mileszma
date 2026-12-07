import type React from "react";
import type { ShoppingLine, ShoppingPlan, ShoppingWarning } from "../api/types";
import { formatHuf, formatQuantity } from "../lib/format";
import { kifliProductUrl } from "../lib/kifli";

export interface ShoppingPlanViewProps {
  plan: ShoppingPlan;
  onPacksChange?: (productId: number, packs: number) => void;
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

function LineRow({ line, onPacksChange }: { line: ShoppingLine; onPacksChange?: ShoppingPlanViewProps["onPacksChange"] }) {
  const leftover = leftoverText(line);
  return (
    <li className="flex gap-4 py-4">
      {line.image_url ? (
        <img src={line.image_url} alt={line.name} className="size-16 shrink-0 rounded-lg object-contain bg-white" />
      ) : (
        <div className="size-16 shrink-0 rounded-lg bg-gray-100" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium text-gray-900">{line.name}</p>
        {line.textual_amount && <p className="text-sm text-gray-500">{line.textual_amount}</p>}
        <p className="text-sm text-gray-700">{`Szükséges: ${formatQuantity(line.required, line.unit)}`}</p>
        {leftover && (
          <p className={`text-sm ${line.leftover! < 0 ? "text-red-600" : "text-gray-500"}`}>{leftover}</p>
        )}
        {line.warnings.map((w) => (
          <p key={w} className="text-sm text-amber-700">
            {WARNINGS[w] ?? w}
          </p>
        ))}
        <a
          href={kifliProductUrl(line.product_id)}
          target="_blank"
          rel="noreferrer"
          className="inline-block text-sm font-medium text-green-700 underline"
        >
          Megnézem a Kiflin
        </a>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <input
          type="number"
          min={0}
          step={1}
          aria-label={`Csomagok száma: ${line.name}`}
          value={line.packs}
          readOnly={!onPacksChange}
          onChange={(e) => {
            const packs = Number.parseInt(e.target.value, 10);
            if (Number.isFinite(packs) && packs >= 0) onPacksChange?.(line.product_id, packs);
          }}
          className="w-20 rounded-md border border-gray-300 px-2 py-1 text-right"
        />
        <p className="font-medium text-gray-900">{formatHuf(line.cost)}</p>
      </div>
    </li>
  );
}

export function ShoppingPlanView({ plan, onPacksChange }: ShoppingPlanViewProps): React.ReactNode {
  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-lg font-semibold text-gray-900">Rendelés a Kifliről</h2>
        {plan.lines.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">Nincs mit rendelni.</p>
        ) : (
          <ul className="divide-y divide-gray-200">
            {plan.lines.map((line) => (
              <LineRow key={line.product_id} line={line} onPacksChange={onPacksChange} />
            ))}
          </ul>
        )}
      </section>

      {plan.home_items.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900">Otthon megvan</h2>
          <ul className="mt-2 divide-y divide-gray-100">
            {plan.home_items.map((item) => (
              <li key={`${item.name}|${item.unit}`} className="flex justify-between py-2 text-sm">
                <span className="text-gray-900">{item.name}</span>
                <span className="text-gray-500">
                  {item.amount === null || item.unit === null ? "ízlés szerint" : formatQuantity(item.amount, item.unit)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex justify-between border-t border-gray-300 pt-4 text-lg font-semibold">
        <span>Összesen</span>
        <span>{formatHuf(plan.total_cost)}</span>
      </div>
    </div>
  );
}
