import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, errorMessage } from "../api/client";
import type { Ingredient, KifliProduct, RecipeIn, Side, Unit } from "../api/types";
import { formatHuf, unitLabel } from "../lib/format";
import { kifliProductUrl } from "../lib/kifli";

const UNITS: Unit[] = ["g", "dkg", "kg", "ml", "cl", "dl", "l", "pcs"];

interface IngredientDraft {
  key: number;
  name: string;
  amount: string;
  unit: Unit | "";
  source: Ingredient["source"];
  kifli_product: KifliProduct | null;
}

let nextKey = 1;

function toDraft(i: Ingredient): IngredientDraft {
  return {
    key: nextKey++,
    name: i.name,
    amount: i.amount === null ? "" : String(i.amount),
    unit: i.unit ?? "",
    source: i.source,
    kifli_product: i.kifli_product,
  };
}

function emptyDraft(): IngredientDraft {
  return { key: nextKey++, name: "", amount: "", unit: "g", source: "home", kifli_product: null };
}

function fromDraft(d: IngredientDraft): Ingredient {
  const amount = d.amount.trim() === "" ? null : Number(d.amount.replace(",", "."));
  return {
    name: d.name,
    amount,
    unit: amount === null ? null : d.unit || null,
    source: d.source,
    kifli_product: d.source === "kifli" ? d.kifli_product : null,
  };
}

function ProductCard({ product, onClear }: { product: KifliProduct; onClear?: () => void }) {
  return (
    <div className="flex gap-3 rounded-lg border border-green-200 bg-green-50 p-3">
      {product.image_url && (
        <img src={product.image_url} alt={product.name} className="size-14 shrink-0 rounded bg-white object-contain" />
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-gray-900">{product.name}</p>
        <p className="text-gray-600">
          {formatHuf(product.price)}
          {product.textual_amount && ` · ${product.textual_amount}`}
          {!product.in_stock && <span className="text-amber-700"> · jelenleg nem kapható</span>}
        </p>
        {product.description && <p className="mt-1 line-clamp-2 text-gray-500">{product.description}</p>}
        <a
          href={kifliProductUrl(product.product_id)}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block font-medium text-green-700 underline"
        >
          Megnézem a Kiflin
        </a>
      </div>
      {onClear && (
        <button type="button" onClick={onClear} className="self-start text-sm text-gray-600 underline">
          Másik termék
        </button>
      )}
    </div>
  );
}

function ProductPicker({ label, onPick }: { label: string; onPick: (p: KifliProduct) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KifliProduct[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResults(await api.searchKifli(query.trim()));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function pick(p: KifliProduct) {
    setBusy(true);
    setError(null);
    try {
      const details = await api.getKifliProduct(p.product_id);
      onPick({ ...details, image_url: p.image_url ?? details.image_url });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          type="search"
          aria-label={`Kifli keresés: ${label}`}
          placeholder="Keresés a Kiflin, pl. joghurt"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void search();
            }
          }}
          className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm"
        />
        <button
          type="button"
          onClick={() => void search()}
          disabled={busy}
          className="rounded-md border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-50"
        >
          Keresés
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {results?.length === 0 && <p className="text-sm text-gray-500">Nincs találat.</p>}
      {results && results.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-md border border-gray-200 bg-white">
          {results.map((p) => (
            <li key={p.product_id}>
              <button
                type="button"
                onClick={() => void pick(p)}
                disabled={busy}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50 disabled:opacity-50"
              >
                {p.image_url ? (
                  <img src={p.image_url} alt="" className="size-10 shrink-0 rounded object-contain" />
                ) : (
                  <span className="size-10 shrink-0 rounded bg-gray-100" />
                )}
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium text-gray-900">{p.name}</span>
                  <span className="text-gray-500">
                    {formatHuf(p.price)}
                    {p.textual_amount && ` · ${p.textual_amount}`}
                    {!p.in_stock && " · jelenleg nem kapható"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function IngredientRow({
  draft,
  index,
  onChange,
  onRemove,
}: {
  draft: IngredientDraft;
  index: number;
  onChange: (d: IngredientDraft) => void;
  onRemove: () => void;
}) {
  const label = draft.name.trim() || `${index + 1}. hozzávaló`;
  return (
    <li className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          inputMode="decimal"
          aria-label={`Mennyiség: ${label}`}
          placeholder="Mennyiség"
          value={draft.amount}
          onChange={(e) => onChange({ ...draft, amount: e.target.value })}
          className="w-24 rounded-md border border-gray-300 px-2 py-1 text-sm"
        />
        <select
          aria-label={`Mértékegység: ${label}`}
          value={draft.unit}
          onChange={(e) => onChange({ ...draft, unit: e.target.value as Unit | "" })}
          className="rounded-md border border-gray-300 px-2 py-1 text-sm"
        >
          <option value="">—</option>
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {unitLabel(u)}
            </option>
          ))}
        </select>
        <input
          aria-label={`Hozzávaló neve (${index + 1}.)`}
          placeholder="Hozzávaló"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          className="min-w-40 flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm"
        />
        <div role="group" aria-label={`Forrás: ${label}`} className="flex overflow-hidden rounded-md border border-gray-300 text-sm">
          {(["home", "kifli"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={draft.source === s}
              onClick={() => onChange({ ...draft, source: s })}
              className={`px-3 py-1 ${draft.source === s ? "bg-green-600 text-white" : "bg-white text-gray-700 hover:bg-gray-50"}`}
            >
              {s === "home" ? "Otthon" : "Kifli"}
            </button>
          ))}
        </div>
        <button type="button" onClick={onRemove} aria-label={`Eltávolítás: ${label}`} className="px-2 text-sm text-gray-500 hover:text-red-600">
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

export function DishEditPage() {
  const { id } = useParams();
  const recipeId = id ? Number(id) : null;
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [servings, setServings] = useState("4");
  const [steps, setSteps] = useState("");
  const [notes, setNotes] = useState("");
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([emptyDraft()]);
  // Not editable here yet (milestone 1, feature 7); carried through so a save does not reset them.
  const [meals, setMeals] = useState<string[]>([]);
  const [side, setSide] = useState<Side>("none");
  const [loading, setLoading] = useState(recipeId !== null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (recipeId === null) return;
    api.getRecipe(recipeId).then(
      (r) => {
        setTitle(r.title);
        setServings(String(r.servings));
        setSteps(r.steps.join("\n"));
        setNotes(r.notes);
        setIngredients(r.ingredients.map(toDraft));
        setMeals(r.meals);
        setSide(r.side);
        setLoading(false);
      },
      (e) => {
        setError(errorMessage(e));
        setLoading(false);
      },
    );
  }, [recipeId]);

  function updateIngredient(key: number, d: IngredientDraft) {
    setIngredients((list) => list.map((i) => (i.key === key ? d : i)));
  }

  function validate(): string | null {
    if (!title.trim()) return "Adj nevet az ételnek.";
    if (!(Number.parseInt(servings, 10) >= 1)) return "Az adagszám legalább 1 legyen.";
    for (const d of ingredients) {
      const name = d.name.trim() || "Egy hozzávaló";
      if (!d.name.trim()) return "Minden hozzávalónak kell név.";
      const amount = fromDraft(d).amount;
      if (amount !== null && !(amount > 0)) return `${name}: a mennyiség legyen 0-nál nagyobb.`;
      if (amount !== null && !d.unit) return `${name}: válassz mértékegységet.`;
      if (d.source === "kifli" && amount === null) return `${name}: a Kifliről rendelt hozzávalóhoz mennyiség kell.`;
      if (d.source === "kifli" && !d.kifli_product) return `${name}: válassz Kifli terméket.`;
    }
    return null;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    const body: RecipeIn = {
      title: title.trim(),
      servings: Number.parseInt(servings, 10),
      steps: steps.split("\n").map((s) => s.trim()).filter(Boolean),
      notes,
      ingredients: ingredients.map(fromDraft),
      meals,
      side,
    };
    setSaving(true);
    setError(null);
    try {
      if (recipeId === null) await api.createRecipe(body);
      else await api.updateRecipe(recipeId, body);
      navigate("/etelek");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (recipeId === null) return;
    try {
      await api.deleteRecipe(recipeId);
      navigate("/etelek");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (loading) return <p className="text-gray-500">Betöltés…</p>;

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">{recipeId === null ? "Új étel" : "Étel szerkesztése"}</h1>
        <Link to="/etelek" className="text-sm text-gray-600 underline">
          Vissza az ételekhez
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <label className="block text-sm font-medium text-gray-700">
          Név
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2"
          />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Adag
          <input
            type="number"
            min={1}
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2"
          />
        </label>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">Hozzávalók</h2>
        <ul className="space-y-3">
          {ingredients.map((d, index) => (
            <IngredientRow
              key={d.key}
              draft={d}
              index={index}
              onChange={(next) => updateIngredient(d.key, next)}
              onRemove={() => setIngredients((list) => list.filter((i) => i.key !== d.key))}
            />
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setIngredients((list) => [...list, emptyDraft()])}
          className="rounded-md border border-dashed border-gray-400 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
        >
          Hozzávaló hozzáadása
        </button>
      </section>

      <label className="block text-sm font-medium text-gray-700">
        Elkészítés (soronként egy lépés)
        <textarea
          value={steps}
          onChange={(e) => setSteps(e.target.value)}
          rows={6}
          className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2"
        />
      </label>

      <label className="block text-sm font-medium text-gray-700">
        Megjegyzés
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2"
        />
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
        >
          Mentés
        </button>
        {recipeId !== null &&
          (confirmDelete ? (
            <>
              <span className="text-sm text-gray-700">Biztosan törlöd?</span>
              <button
                type="button"
                onClick={() => void remove()}
                className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Igen, törlöm
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="text-sm text-gray-600 underline">
                Mégse
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
            >
              Törlés
            </button>
          ))}
      </div>
    </form>
  );
}
