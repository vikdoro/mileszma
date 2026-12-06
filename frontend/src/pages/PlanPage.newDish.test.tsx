// Spec: docs/milestones/01-meal-planner/10-new-dish-from-the-picker.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";
import { DishesPage } from "./DishesPage";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const HOLNAP = "Holnap · csütörtök, márc. 7.";
const MA_EBED = "szerda, márc. 6. · Ebéd";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];
const TEAM = [{ id: "me", name: "Én" }];
const UPDATED = "2030-01-01T00:00:00Z";

interface Dish {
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
const dish = (id: number, title: string, side = "none", meals: string[] = []): Dish => ({
  id,
  title,
  servings: 4,
  steps: [],
  notes: "",
  ingredients: [],
  meals,
  side,
  updated_at: UPDATED,
});
const summary = (d: Dish) => ({
  id: d.id,
  title: d.title,
  servings: d.servings,
  ingredient_count: d.ingredients.length,
  updated_at: d.updated_at,
  meals: d.meals,
  side: d.side,
});
const SEED = [
  dish(1, "Gulyásleves"),
  dish(2, "Lecsó"),
  dish(3, "Rizs", "is_side"),
  dish(4, "Pörkölt", "needs_side", ["ebed", "vacsora"]),
  dish(5, "Palacsinta", "none", ["reggeli", "uzsonna", "vacsora"]),
  dish(6, "Rakott krumpli"),
  dish(7, "Tükörtojás", "none", ["reggeli"]),
];

interface Slot {
  date: string;
  meal: string;
  not_cooking: boolean;
  entries: { leftover: boolean; dish: number | null; servings: number | null; cook: string | null }[];
}
const place = (dish: number) => ({ leftover: false, dish, servings: null, cook: null });
const NEW_BODY = { title: "Halászlé", servings: 4, steps: [], notes: "", ingredients: [], meals: [], side: "none" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// An in-memory backend: dishes can be created (POST /api/recipes) and read back; PUT replaces a plan slot.
let dishes: Dish[];
let store: Map<string, Slot>;
let calls: string[];
let posts: unknown[];
let puts: { url: string; body: unknown }[];

function stubBackend(opts: { createFails?: boolean; putFails?: boolean } = {}) {
  dishes = SEED.map((d) => ({ ...d }));
  store = new Map();
  calls = [];
  posts = [];
  puts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(TEAM);
        if (url === "/api/kifli/status") return json({ connected: false });
        if (url === "/api/recipes") return json(dishes.map(summary));
        const r = url.match(/^\/api\/recipes\/(\d+)$/);
        if (r) {
          const d = dishes.find((x) => x.id === Number(r[1]));
          return d ? json(d) : json({ detail: "not_found" }, 404);
        }
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      if (method === "POST" && url === "/api/recipes") {
        const body = JSON.parse(String(init?.body));
        posts.push(body);
        if (opts.createFails) return json({ detail: "boom" }, 500);
        const created: Dish = { ...body, id: Math.max(...dishes.map((d) => d.id)) + 1, updated_at: UPDATED };
        dishes.push(created);
        return json(created, 201);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        if (opts.putFails) return json({ detail: "boom" }, 500);
        const saved: Slot = { date: p[1], meal: p[2], not_cooking: body.not_cooking, entries: body.entries };
        if (saved.not_cooking || saved.entries.length) store.set(`${p[1]}|${p[2]}`, saved);
        else store.delete(`${p[1]}|${p[2]}`);
        return json(saved);
      }
      return json({ detail: "unexpected" }, 405);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<PlanPage today={TODAY} />} />
        <Route path="/etelek" element={<DishesPage />} />
        <Route path="/etelek/:id" element={<DishEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
}
async function loaded() {
  await screen.findAllByRole("region");
}
function card(name: string) {
  return within(screen.getByTestId("plan-days")).getByRole("region", { name });
}
function row(cardName: string, meal: string) {
  return within(card(cardName)).getByRole("group", { name: meal });
}
function chipTitles(r: HTMLElement) {
  return [...r.querySelectorAll('[data-kind="dish"]')].map((c) => c.firstElementChild?.textContent ?? c.textContent);
}
async function openPicker(cardName: string, meal: string) {
  await userEvent.click(within(row(cardName, meal)).getByRole("button", { name: /: étel hozzáadása$/ }));
  return screen.getByRole("dialog");
}
const results = (dlg: HTMLElement) => within(dlg).getByRole("group", { name: "Összes étel" });
const search = (dlg: HTMLElement) => within(dlg).getByRole("searchbox", { name: "Étel keresése" });
const newDishButton = (dlg: HTMLElement) => within(results(dlg)).queryByRole("button", { name: /^Új étel/ });

describe("PlanPage picker: new dish offer", () => {
  it("offers a new dish for a name no dish has, after any partial matches, and not for an existing name", async () => {
    stubBackend();
    renderApp();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");

    await userEvent.type(search(dlg), "Halászlé");
    expect(within(results(dlg)).getByRole("button", { name: "Új étel: „Halászlé”" })).toHaveAttribute("data-new-dish");
    expect(results(dlg).querySelectorAll("[data-result]")).toHaveLength(0);
    expect(within(dlg).queryByText("Nincs ilyen mentett étel.")).toBeNull();

    // Same name as Lecsó ignoring case and accents: no offer.
    await userEvent.clear(search(dlg));
    await userEvent.type(search(dlg), "lecso");
    expect(results(dlg).querySelector('[data-result="2"]')).not.toBeNull();
    expect(newDishButton(dlg)).toBeNull();

    // A partial match is a different name: the result first, then the offer.
    await userEvent.clear(search(dlg));
    await userEvent.type(search(dlg), "Lecs");
    const buttons = [...results(dlg).querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("data-result") ?? (b.hasAttribute("data-new-dish") ? "new" : "?"))).toEqual(["2", "new"]);
    expect(within(results(dlg)).getByRole("button", { name: "Új étel: „Lecs”" })).toBeInTheDocument();

    // Empty search: no offer.
    await userEvent.clear(search(dlg));
    expect(newDishButton(dlg)).toBeNull();
    expect(posts).toHaveLength(0);
    expect(puts).toHaveLength(0);
  });
});

describe("PlanPage picker: creating a new dish", () => {
  it("creates the dish with only a name and default servings, places it, and opens its panel with the editor link", async () => {
    stubBackend();
    renderApp();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(search(dlg), "  Halászlé ");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Új étel: „Halászlé”" }));

    await within(row(MA, "Ebéd")).findByText("Halászlé");
    expect(posts).toEqual([NEW_BODY]);
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(8)] } }]);
    expect(calls.indexOf("POST /api/recipes")).toBeLessThan(calls.indexOf("PUT /api/plan/2030-03-06/ebed"));
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Halászlé"]);
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();

    const panel = await screen.findByRole("dialog", { name: MA_EBED });
    expect(within(panel).getByRole("heading", { name: "Halászlé" })).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "Étel szerkesztése" })).toHaveAttribute("href", "/etelek/8");
    expect(within(panel).getByRole("button", { name: "Eltávolítás innen" })).toBeInTheDocument();
  });

  it("Enter creates it when nothing matches; after a reload it is still placed and the search finds it", async () => {
    stubBackend();
    const first = renderApp();
    await loaded();
    let dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(search(dlg), "Halászlé{Enter}");
    await within(row(MA, "Ebéd")).findByText("Halászlé");
    expect(posts).toEqual([NEW_BODY]);
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Bezárás" }));

    first.unmount();
    renderApp();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Halászlé");
    dlg = await openPicker(HOLNAP, "Ebéd");
    await userEvent.type(search(dlg), "halaszle");
    expect(results(dlg).querySelector('[data-result="8"]')).not.toBeNull();
    expect(newDishButton(dlg)).toBeNull();
    expect(posts).toHaveLength(1);
  });

  it("the new dish is in the dish list and opens in the editor", async () => {
    stubBackend();
    const first = renderApp();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(search(dlg), "Halászlé");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Új étel: „Halászlé”" }));
    const panel = await screen.findByRole("dialog", { name: MA_EBED });
    await userEvent.click(within(panel).getByRole("link", { name: "Étel szerkesztése" }));

    expect(await screen.findByDisplayValue("Halászlé")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Név" })).toHaveValue("Halászlé");
    expect(screen.getByRole("spinbutton", { name: "Adag" })).toHaveValue(4);
    expect(calls).toContain("GET /api/recipes/8");

    first.unmount();
    renderApp("/etelek");
    expect(await screen.findByText("Halászlé")).toBeInTheDocument();
  });

  it("a failed create leaves the slot alone and says so", async () => {
    stubBackend({ createFails: true });
    renderApp();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(search(dlg), "Halászlé");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Új étel: „Halászlé”" }));

    expect(await screen.findByText("Az ételt nem sikerült létrehozni.")).toHaveAttribute("role", "alert");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toHaveLength(0);
    expect(chipTitles(row(MA, "Ebéd"))).toEqual([]);
  });

  it("a failed slot save after creating keeps the new dish but not the placement", async () => {
    stubBackend({ putFails: true });
    renderApp();
    await loaded();
    let dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(search(dlg), "Halászlé");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Új étel: „Halászlé”" }));

    expect(await screen.findByText("A változást nem sikerült menteni.")).toHaveAttribute("role", "alert");
    expect(posts).toHaveLength(1);
    expect(puts).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(chipTitles(row(MA, "Ebéd"))).toEqual([]);

    dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(search(dlg), "halá");
    expect(results(dlg).querySelector('[data-result="8"]')).not.toBeNull();
  });
});
