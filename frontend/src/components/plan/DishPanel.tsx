import { Link } from "react-router-dom";
import type { RecipeSummary } from "../../api/types";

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
  onRemove,
}: {
  dishId: number;
  dishes: Map<number, RecipeSummary>;
  onRemove: () => void;
}) {
  const dish = dishes.get(dishId);
  return (
    <>
      <h2 className="break-words text-lg font-bold text-gray-900">{dish?.title ?? "Ismeretlen étel"}</h2>
      {dish && (
        <Link to={`/etelek/${dish.id}`} className="mt-1 inline-block py-1 text-sm text-green-700 underline">
          Étel szerkesztése
        </Link>
      )}
      <RemoveButton onRemove={onRemove} />
    </>
  );
}
