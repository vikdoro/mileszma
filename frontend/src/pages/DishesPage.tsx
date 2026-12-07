import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage, loginUrl } from "../api/client";
import type { RecipeSummary } from "../api/types";
import { useKifliEnabled } from "../lib/kifliSwitch";
import { normalizeTitle } from "../lib/picker";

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
  const kifliEnabled = useKifliEnabled();
  const [recipes, setRecipes] = useState<RecipeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.listRecipes().then(setRecipes, (e) => setError(errorMessage(e)));
  }, []);

  const q = normalizeTitle(query);
  const narrowed = q !== "" || onlyMissing;
  const shown = (recipes ?? []).filter(
    (r) => normalizeTitle(r.title).includes(q) && (!onlyMissing || r.ingredient_count === 0),
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Ételek</h1>
        {kifliEnabled && <KifliBadge />}
      </div>
      <div className="flex gap-3">
        <Link to="/etelek/uj" className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700">
          Új étel
        </Link>
        {kifliEnabled && (
          <Link to="/bevasarlas" className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50">
            Bevásárlás
          </Link>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {recipes?.length === 0 && <p className="text-gray-500">Még nincs étel.</p>}
      {recipes && recipes.length > 0 && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <input
                ref={searchRef}
                type="search"
                aria-label="Étel keresése"
                placeholder="Keresés név szerint…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-h-10 w-full rounded-md border border-gray-300 px-3 pr-10 text-base [&::-webkit-search-cancel-button]:hidden"
              />
              {query !== "" && (
                <button
                  type="button"
                  aria-label="Keresés törlése"
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  className="absolute right-0 top-0 flex size-10 items-center justify-center text-gray-500 hover:text-gray-800"
                >
                  <span aria-hidden="true">✕</span>
                </button>
              )}
            </div>
            <label className="inline-flex min-h-10 items-center gap-2 text-sm text-gray-800">
              <input
                type="checkbox"
                checked={onlyMissing}
                onChange={(e) => setOnlyMissing(e.target.checked)}
                className="size-5"
              />
              Csak hozzávaló nélküliek
            </label>
          </div>
          <p aria-live="polite" className="text-sm text-gray-500">
            {narrowed ? `${shown.length} / ${recipes.length} étel` : `${recipes.length} étel`}
          </p>
          {shown.length > 0 ? (
            <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
              {shown.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/etelek/${r.id}`}
                    className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 hover:bg-gray-50"
                  >
                    <span className="min-w-0 break-words font-medium text-gray-900">{r.title}</span>
                    <span className="flex shrink-0 items-center gap-2 text-sm text-gray-500">
                      {r.ingredient_count > 0 ? (
                        <>
                          {r.servings} adag · {r.ingredient_count} hozzávaló
                        </>
                      ) : (
                        <>
                          <span>{r.servings} adag</span>
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            nincs hozzávaló
                          </span>
                        </>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-gray-500">{q !== "" ? "Nincs ilyen nevű étel." : "Minden ételnek van hozzávalója."}</p>
          )}
        </>
      )}
    </div>
  );
}
