import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage, loginUrl } from "../api/client";
import type { RecipeSummary } from "../api/types";

function KifliBadge() {
  const [connected, setConnected] = useState<boolean | null>(null);

  useEffect(() => {
    api.kifliStatus().then((s) => setConnected(s.connected), () => setConnected(false));
  }, []);

  if (connected === null) return null;
  return connected ? (
    <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-800">Kifli csatlakoztatva</span>
  ) : (
    <span className="flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-700">
      Kifli nincs csatlakoztatva
      <a href={loginUrl} className="font-medium text-green-700 underline">
        Csatlakozás
      </a>
    </span>
  );
}

export function DishesPage() {
  const [recipes, setRecipes] = useState<RecipeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listRecipes().then(setRecipes, (e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Ételek</h1>
        <KifliBadge />
      </div>
      <div className="flex gap-3">
        <Link to="/etelek/uj" className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700">
          Új étel
        </Link>
        <Link to="/bevasarlas" className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50">
          Bevásárlás
        </Link>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {recipes?.length === 0 && <p className="text-gray-500">Még nincs étel.</p>}
      {recipes && recipes.length > 0 && (
        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {recipes.map((r) => (
            <li key={r.id}>
              <Link to={`/etelek/${r.id}`} className="flex justify-between px-4 py-3 hover:bg-gray-50">
                <span className="font-medium text-gray-900">{r.title}</span>
                <span className="text-sm text-gray-500">
                  {r.servings} adag · {r.ingredient_count} hozzávaló
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
