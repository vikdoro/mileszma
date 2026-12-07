// The planned dishes that have no ingredient list, so nothing is silently missing from the shop.
// Spec: docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md
import { useId } from "react";
import type React from "react";
import { Link } from "react-router-dom";
import type { DishWithoutIngredients } from "../api/types";
import { datesText } from "../lib/review";

export function DishesWithoutIngredients({
  dishes,
  returnTo,
}: {
  dishes: DishWithoutIngredients[];
  returnTo: string;
}): React.ReactNode {
  const headingId = useId();
  if (dishes.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
      <h2 id={headingId} className="font-semibold text-amber-900">
        Hozzávaló nélküli ételek
      </h2>
      <p className="text-sm text-amber-900">Ezekhez nincs hozzávaló, ezért nem veszünk hozzájuk semmit.</p>
      <ul className="mt-1">
        {dishes.map((dish) => (
          <li key={dish.dish_id} className="flex flex-wrap items-center gap-x-2">
            <Link
              to={`/etelek/${dish.dish_id}`}
              state={{ from: returnTo }}
              className="inline-flex min-h-10 items-center break-words font-medium text-green-700 underline"
            >
              {dish.title}
            </Link>
            <span className="text-sm text-gray-600">{datesText(dish.dates)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
