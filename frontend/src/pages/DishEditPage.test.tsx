// Spec: docs/milestones/01-meal-planner/07-dish-editor-meals-and-side.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";

const DEFAULT_MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];

interface StoredDish {
  id: number;
  title: string;
  servings: number;
  steps: string[];
  notes: string;
  ingredients: unknown[];
  meals: string[];
  side: string;
  updated_at: string;
}

function dish(over: Partial<StoredDish> = {}): StoredDish {
  return {
    id: 5,
    title: "Lecsó",
    servings: 4,
    steps: [],
    notes: "",
    ingredients: [],
    meals: [],
    side: "none",
    updated_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

function json(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}

// A small stateful fake of the backend: dishes by id, and the meals setting.
function stubBackend(opts: { dishes?: StoredDish[]; meals?: unknown[] | "fail" } = {}) {
  const store = new Map<number, StoredDish>((opts.dishes ?? []).map((d) => [d.id, d]));
  const meals = opts.meals ?? DEFAULT_MEALS;
  const calls: Call[] = [];
  let nextId = 100;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === "/api/settings/meals" && method === "GET") {
        return meals === "fail" ? json({ detail: "boom" }, 500) : json(meals);
      }
      if (url === "/api/recipes" && method === "POST") {
        const saved = { ...dish(), ...(body as Partial<StoredDish>), id: nextId++ };
        store.set(saved.id, saved);
        return json(saved);
      }
      const m = url.match(/^\/api\/recipes\/(\d+)$/);
      if (m) {
        const id = Number(m[1]);
        if (method === "GET") return store.has(id) ? json(store.get(id)) : json({ detail: "recipe_not_found" }, 404);
        if (method === "PUT") {
          const saved = { ...store.get(id)!, ...(body as Partial<StoredDish>), id };
          store.set(id, saved);
          return json(saved);
        }
      }
      return json({ detail: "not_found" }, 404);
    }),
  );
  return { store, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/etelek" element={<h1>Ételek</h1>} />
        <Route path="/etelek/uj" element={<DishEditPage />} />
        <Route path="/etelek/:id" element={<DishEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function mealsGroup() {
  return screen.getByRole("group", { name: "Étkezések" });
}

function sideGroup() {
  return screen.getByRole("group", { name: "Köret" });
}

async function mealBoxes() {
  await within(mealsGroup()).findAllByRole("checkbox");
  return within(mealsGroup()).getAllByRole("checkbox");
}

function lastSave(calls: Call[]) {
  const saves = calls.filter((c) => c.method === "POST" || c.method === "PUT");
  return saves[saves.length - 1];
}

describe("DishEditPage: meals it suits and side", () => {
  it("offers one unticked checkbox per meal from the settings, in order, shown as every meal", async () => {
    const { calls } = stubBackend();
    renderAt("/etelek/uj");
    const boxes = await mealBoxes();
    expect(calls).toContainEqual({ method: "GET", url: "/api/settings/meals", body: null });
    expect(boxes).toHaveLength(5);
    for (const [i, name] of ["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"].entries()) {
      expect(within(mealsGroup()).getByRole("checkbox", { name })).toBe(boxes[i]);
      expect(boxes[i]).not.toBeChecked();
    }
    expect(within(mealsGroup()).getByText("Minden étkezéshez illik.")).toBeInTheDocument();
  });

  it("uses the meals setting as it is now (renamed, added, reordered)", async () => {
    stubBackend({ meals: [{ id: "m_1a2b3c4d", name: "Éjféli nasi" }, { id: "ebed", name: "Ebédke" }] });
    renderAt("/etelek/uj");
    const boxes = await mealBoxes();
    expect(boxes).toHaveLength(2);
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Éjféli nasi" })).toBe(boxes[0]);
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Ebédke" })).toBe(boxes[1]);
  });

  it("offers the three side options with 'Egyik sem' chosen for a new dish", async () => {
    stubBackend();
    renderAt("/etelek/uj");
    const radios = within(sideGroup()).getAllByRole("radio");
    expect(radios).toHaveLength(3);
    for (const [i, name] of ["Egyik sem", "Ez egy köret", "Köret kell mellé"].entries()) {
      expect(within(sideGroup()).getByRole("radio", { name })).toBe(radios[i]);
    }
    expect(within(sideGroup()).getByRole("radio", { name: "Egyik sem" })).toBeChecked();
    expect(within(sideGroup()).getByRole("radio", { name: "Ez egy köret" })).not.toBeChecked();
    expect(within(sideGroup()).getByRole("radio", { name: "Köret kell mellé" })).not.toBeChecked();
  });

  it("creates a dish with two meals in settings order and 'needs a side'", async () => {
    const { calls } = stubBackend();
    renderAt("/etelek/uj");
    await mealBoxes();
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), "Lecsó");
    await userEvent.click(within(mealsGroup()).getByRole("checkbox", { name: "Vacsora" }));
    await userEvent.click(within(mealsGroup()).getByRole("checkbox", { name: "Ebéd" }));
    expect(within(mealsGroup()).queryByText("Minden étkezéshez illik.")).toBeNull();
    await userEvent.click(within(sideGroup()).getByRole("radio", { name: "Köret kell mellé" }));
    // The new dish has an empty ingredient row from the start; remove it so the dish is valid.
    for (const b of screen.queryAllByRole("button", { name: /^Eltávolítás/ })) await userEvent.click(b);
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    const save = lastSave(calls);
    expect(save.method).toBe("POST");
    expect(save.url).toBe("/api/recipes");
    expect(save.body).toMatchObject({ title: "Lecsó", meals: ["ebed", "vacsora"], side: "needs_side" });
  });

  it("shows the saved choices when the dish is reopened (round trip)", async () => {
    const { store } = stubBackend();
    const first = renderAt("/etelek/uj");
    await mealBoxes();
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), "Lecsó");
    await userEvent.click(within(mealsGroup()).getByRole("checkbox", { name: "Ebéd" }));
    await userEvent.click(within(mealsGroup()).getByRole("checkbox", { name: "Vacsora" }));
    await userEvent.click(within(sideGroup()).getByRole("radio", { name: "Köret kell mellé" }));
    for (const b of screen.queryAllByRole("button", { name: /^Eltávolítás/ })) await userEvent.click(b);
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    first.unmount();

    const [saved] = [...store.values()];
    renderAt(`/etelek/${saved.id}`);
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await mealBoxes();
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Ebéd" })).toBeChecked();
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Vacsora" })).toBeChecked();
    for (const name of ["Reggeli", "Tízórai", "Uzsonna"]) {
      expect(within(mealsGroup()).getByRole("checkbox", { name })).not.toBeChecked();
    }
    expect(within(sideGroup()).getByRole("radio", { name: "Köret kell mellé" })).toBeChecked();
  });

  it("loads an existing dish's choices and saves them back unchanged", async () => {
    const { calls } = stubBackend({ dishes: [dish({ meals: ["vacsora", "ebed"], side: "is_side" })] });
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await mealBoxes();
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Ebéd" })).toBeChecked();
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Vacsora" })).toBeChecked();
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Reggeli" })).not.toBeChecked();
    expect(within(sideGroup()).getByRole("radio", { name: "Ez egy köret" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    const save = lastSave(calls);
    expect(save).toMatchObject({ method: "PUT", url: "/api/recipes/5" });
    // Unchanged ticks are sent in the meals setting's order.
    expect(save.body).toMatchObject({ meals: ["ebed", "vacsora"], side: "is_side" });
  });

  it("saves an empty list when every meal is unticked, shown as every meal", async () => {
    const { calls } = stubBackend({ dishes: [dish({ meals: ["reggeli", "uzsonna"], side: "needs_side" })] });
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await mealBoxes();
    expect(within(mealsGroup()).queryByText("Minden étkezéshez illik.")).toBeNull();
    await userEvent.click(within(mealsGroup()).getByRole("checkbox", { name: "Reggeli" }));
    await userEvent.click(within(mealsGroup()).getByRole("checkbox", { name: "Uzsonna" }));
    expect(within(mealsGroup()).getByText("Minden étkezéshez illik.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(lastSave(calls).body).toMatchObject({ meals: [], side: "needs_side" });
  });

  it("switches the side setting between all three values", async () => {
    const { calls } = stubBackend({ dishes: [dish({ side: "needs_side" })] });
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await userEvent.click(within(sideGroup()).getByRole("radio", { name: "Ez egy köret" }));
    expect(within(sideGroup()).getByRole("radio", { name: "Köret kell mellé" })).not.toBeChecked();
    await userEvent.click(within(sideGroup()).getByRole("radio", { name: "Egyik sem" }));
    expect(within(sideGroup()).getByRole("radio", { name: "Egyik sem" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(lastSave(calls).body).toMatchObject({ side: "none" });
  });

  it("drops a meal id that is no longer in the settings when saving", async () => {
    const { calls } = stubBackend({ dishes: [dish({ meals: ["ejfel", "ebed"] })] });
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    const boxes = await mealBoxes();
    expect(boxes).toHaveLength(5);
    expect(within(mealsGroup()).getByRole("checkbox", { name: "Ebéd" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(lastSave(calls).body).toMatchObject({ meals: ["ebed"] });
  });

  it("keeps the dish's meals unchanged and still edits the side when the meals setting fails to load", async () => {
    const { calls } = stubBackend({ meals: "fail", dishes: [dish({ meals: ["ebed", "vacsora"], side: "none" })] });
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    expect(await within(mealsGroup()).findByText("Az étkezéseket nem sikerült betölteni.")).toBeInTheDocument();
    expect(within(mealsGroup()).queryAllByRole("checkbox")).toHaveLength(0);
    expect(within(mealsGroup()).queryByText("Minden étkezéshez illik.")).toBeNull();
    await userEvent.click(within(sideGroup()).getByRole("radio", { name: "Ez egy köret" }));
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(lastSave(calls).body).toMatchObject({ meals: ["ebed", "vacsora"], side: "is_side" });
  });

  it("shows the form without waiting for the meals setting", async () => {
    let release: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url === "/api/settings/meals"
          ? new Promise<Response>((resolve) => {
              release = resolve;
            })
          : Promise.resolve(json({ detail: "not_found" }, 404)),
      ),
    );
    renderAt("/etelek/uj");
    expect(screen.getByRole("textbox", { name: "Név" })).toBeInTheDocument();
    expect(within(sideGroup()).getByRole("radio", { name: "Egyik sem" })).toBeChecked();
    expect(within(mealsGroup()).getByText("Betöltés…")).toBeInTheDocument();
    release(json(DEFAULT_MEALS));
    expect(await within(mealsGroup()).findByRole("checkbox", { name: "Reggeli" })).toBeInTheDocument();
    expect(within(mealsGroup()).queryByText("Betöltés…")).toBeNull();
  });
});
