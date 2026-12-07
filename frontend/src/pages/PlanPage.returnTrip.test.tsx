// Spec: docs/milestones/02-dishes-and-ingredients/09-opening-the-editor-from-a-placement.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import type { InitialEntry } from "react-router-dom";
import { AppNav } from "../components/AppNav";
import { DishEditPage } from "./DishEditPage";
import { DishesPage } from "./DishesPage";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const RANGE = "/?tol=2030-03-10&ig=2030-03-16"; // Sunday .. Saturday, 7 days
const DEFAULT = "/?tol=2030-03-06&ig=2030-03-10";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "ebed", name: "Ebéd" },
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
const dish = (id: number, title: string): Dish => ({
  id,
  title,
  servings: 4,
  steps: [],
  notes: "",
  ingredients: [],
  meals: [],
  side: "none",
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
const place = (id: number) => ({ leftover: false, dish: id, servings: null, cook: null });
// Gulyásleves is on Monday 11 March (in RANGE, not in the default range); Lecsó is on today.
const SLOTS = [
  { date: "2030-03-11", meal: "ebed", not_cooking: false, entries: [place(1)] },
  { date: TODAY, meal: "vacsora", not_cooking: false, entries: [place(2)] },
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let dishes: Dish[];
let calls: string[];
let deleteResult: { status: number; body?: unknown };
let deleteGate: Promise<void> | null;

function stubBackend(opts: { deleteStatus?: number; deleteBody?: unknown; holdDelete?: Promise<void> } = {}) {
  dishes = [dish(1, "Gulyásleves"), dish(2, "Lecsó")];
  calls = [];
  deleteResult = { status: opts.deleteStatus ?? 204, body: opts.deleteBody };
  deleteGate = opts.holdDelete ?? null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      const r = url.match(/^\/api\/recipes\/(\d+)$/);
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(TEAM);
        if (url === "/api/kifli/status") return json({ connected: false });
        if (url === "/api/recipes") return json(dishes.map(summary));
        if (r) {
          const d = dishes.find((x) => x.id === Number(r[1]));
          return d ? json(d) : json({ detail: "recipe_not_found" }, 404);
        }
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json(SLOTS.filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      if (method === "PUT" && r) {
        const body = JSON.parse(String(init?.body));
        const i = dishes.findIndex((x) => x.id === Number(r[1]));
        dishes[i] = { ...dishes[i], ...body, id: dishes[i].id, updated_at: UPDATED };
        return json(dishes[i]);
      }
      if (method === "DELETE" && r) {
        if (deleteGate) await deleteGate;
        if (deleteResult.status === 204) {
          dishes = dishes.filter((x) => x.id !== Number(r[1]));
          return new Response(null, { status: 204 });
        }
        return json(deleteResult.body ?? { detail: "recipe_not_found" }, deleteResult.status);
      }
      return json({ detail: "unexpected" }, 405);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe() {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where">{loc.pathname + loc.search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        test-back
      </button>
    </>
  );
}

function renderApp(entries: InitialEntry[] = ["/"], initialIndex?: number) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={initialIndex}>
      <AppNav />
      <Probe />
      <Routes>
        <Route path="/" element={<PlanPage today={TODAY} />} />
        <Route path="/etelek" element={<DishesPage />} />
        <Route path="/etelek/:id" element={<DishEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
// Waits for the plan's day cards (the editor's sections are regions too, so look inside plan-days).
async function planLoaded() {
  await within(await screen.findByTestId("plan-days")).findAllByRole("region");
}
function cardNames() {
  return within(screen.getByTestId("plan-days"))
    .getAllByRole("region")
    .map((c) => c.getAttribute("aria-label"));
}
// The day card whose label ends with ", <monthDay>".
function cardOn(monthDay: string) {
  const found = within(screen.getByTestId("plan-days"))
    .getAllByRole("region")
    .find((c) => c.getAttribute("aria-label")!.endsWith(`, ${monthDay}`));
  if (!found) throw new Error(`no day card for ${monthDay}; cards: ${cardNames().join(" | ")}`);
  return found;
}
function chip(monthDay: string, meal: string, title: string) {
  return within(within(cardOn(monthDay)).getByRole("group", { name: meal })).getByRole("button", { name: title });
}
async function editorLoaded() {
  await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
}
// From the plan at RANGE: open Gulyásleves' panel on márc. 11. and follow the editor link.
async function openGulyasEditor() {
  await planLoaded();
  await userEvent.click(chip("márc. 11.", "Ebéd", "Gulyásleves"));
  const panel = screen.getByRole("dialog");
  await userEvent.click(within(panel).getByRole("link", { name: "Étel szerkesztése" }));
  await editorLoaded();
}
async function expectBackOnRange() {
  await planLoaded();
  expect(where()).toBe(RANGE);
  expect(cardNames()).toHaveLength(7);
  expect(cardNames()[0]).toMatch(/, márc\. 10\.$/);
  expect(cardNames()[6]).toMatch(/, márc\. 16\.$/);
  expect(screen.getByLabelText("Első nap")).toHaveValue("2030-03-10");
  expect(screen.getByLabelText("Utolsó nap")).toHaveValue("2030-03-16");
  expect(screen.getByRole("button", { name: "7 nap" })).toHaveAttribute("aria-pressed", "true");
  expect(calls).toContain("GET /api/plan?start=2030-03-10&end=2030-03-16");
  // The panel is not reopened.
  expect(screen.queryByRole("dialog")).toBeNull();
}

describe("PlanPage: range in the URL", () => {
  it("without a query it shows five days from today and leaves the URL alone", async () => {
    stubBackend();
    renderApp(["/"]);
    await planLoaded();
    expect(cardNames()).toHaveLength(5);
    expect(cardNames()[0]).toBe("Ma · szerda, márc. 6.");
    expect(calls.filter((c) => c.startsWith("GET /api/plan"))).toEqual(["GET /api/plan?start=2030-03-06&end=2030-03-10"]);
    expect(where()).toBe("/");
  });

  it("reads tol and ig from the URL", async () => {
    stubBackend();
    renderApp([RANGE]);
    await planLoaded();
    expect(cardNames()).toHaveLength(7);
    expect(cardNames()[0]).toMatch(/^vasárnap, márc\. 10\.$/);
    expect(screen.getByLabelText("Első nap")).toHaveValue("2030-03-10");
    expect(screen.getByLabelText("Utolsó nap")).toHaveValue("2030-03-16");
    expect(calls.filter((c) => c.startsWith("GET /api/plan"))).toEqual(["GET /api/plan?start=2030-03-10&end=2030-03-16"]);
    expect(within(cardOn("márc. 11.")).getByRole("group", { name: "Ebéd" })).toHaveTextContent("Gulyásleves");
  });

  it.each([
    "/?tol=2030-03-10",
    "/?ig=2030-03-16",
    "/?tol=2030-03-16&ig=2030-03-10",
    "/?tol=2030-03-01&ig=2030-04-01",
    "/?tol=2030-02-30&ig=2030-03-02",
    "/?tol=tegnap&ig=holnap",
  ])("falls back to the default range for %s", async (path) => {
    stubBackend();
    renderApp([path]);
    await planLoaded();
    expect(cardNames()).toHaveLength(5);
    expect(cardNames()[0]).toBe("Ma · szerda, márc. 6.");
    expect(calls.filter((c) => c.startsWith("GET /api/plan"))).toEqual(["GET /api/plan?start=2030-03-06&end=2030-03-10"]);
  });

  it("a range change writes tol and ig, replacing the history entry", async () => {
    stubBackend();
    renderApp(["/etelek", "/"], 1);
    await planLoaded();

    await userEvent.click(screen.getByRole("button", { name: "7 nap" }));
    expect(where()).toBe("/?tol=2030-03-06&ig=2030-03-12");
    fireEvent.change(screen.getByLabelText("Első nap"), { target: { value: "2030-03-10" } });
    expect(where()).toBe(RANGE);
    expect(cardNames()).toHaveLength(7);
    expect(calls).toContain("GET /api/plan?start=2030-03-10&end=2030-03-16");

    // No extra history entries: one step back leaves the plan.
    await userEvent.click(screen.getByRole("button", { name: "test-back" }));
    expect(where()).toBe("/etelek");
  });

  it("the Terv nav item opens the default range", async () => {
    stubBackend();
    renderApp([RANGE]);
    await planLoaded();
    await userEvent.click(within(screen.getByRole("navigation", { name: "Fő menü" })).getByRole("link", { name: "Terv" }));
    expect(where()).toBe("/");
    expect(cardNames()).toHaveLength(5);
    expect(cardNames()[0]).toBe("Ma · szerda, márc. 6.");
  });
});

describe("PlanPage: editor link in the dish panel", () => {
  it("links to /etelek/:id with a 40px touch target", async () => {
    stubBackend();
    renderApp([RANGE]);
    await planLoaded();
    await userEvent.click(chip("márc. 11.", "Ebéd", "Gulyásleves"));
    const link = within(screen.getByRole("dialog")).getByRole("link", { name: "Étel szerkesztése" });
    expect(link).toHaveAttribute("href", "/etelek/1");
    expect(link.className).toMatch(/\bmin-h-10\b/);
  });

  it("the editor opened from the plan offers the way back to the plan", async () => {
    stubBackend();
    renderApp([RANGE]);
    await openGulyasEditor();
    expect(where()).toBe("/etelek/1");
    const back = screen.getByRole("link", { name: "Vissza a tervhez" });
    expect(back).toHaveAttribute("href", RANGE);
    expect(screen.queryByRole("link", { name: "Vissza az ételekhez" })).toBeNull();
  });

  it("saving returns to the same range and shows the new title", async () => {
    stubBackend();
    renderApp([RANGE]);
    await openGulyasEditor();
    const name = screen.getByRole("textbox", { name: "Név" });
    await userEvent.clear(name);
    await userEvent.type(name, "Gulyás");
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));

    await expectBackOnRange();
    expect(calls).toContain("PUT /api/recipes/1");
    expect(await within(within(cardOn("márc. 11.")).getByRole("group", { name: "Ebéd" })).findByText("Gulyás")).toBeInTheDocument();
  });

  it("the back link returns to the same range without saving", async () => {
    stubBackend();
    renderApp([RANGE]);
    await openGulyasEditor();
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), " próba");
    await userEvent.click(screen.getByRole("link", { name: "Vissza a tervhez" }));

    await expectBackOnRange();
    expect(calls.filter((c) => !c.startsWith("GET "))).toEqual([]);
    expect(within(within(cardOn("márc. 11.")).getByRole("group", { name: "Ebéd" })).getByText("Gulyásleves")).toBeInTheDocument();
  });

  it("works from the default range too: the trip back lands on the same five days", async () => {
    stubBackend();
    renderApp(["/"]);
    await planLoaded();
    await userEvent.click(chip("márc. 6.", "Vacsora", "Lecsó"));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("link", { name: "Étel szerkesztése" }));
    await editorLoaded();
    expect(screen.getByRole("link", { name: "Vissza a tervhez" })).toHaveAttribute("href", DEFAULT);
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));

    await planLoaded();
    expect(where()).toBe(DEFAULT);
    expect(cardNames()).toHaveLength(5);
    expect(cardNames()[0]).toBe("Ma · szerda, márc. 6.");
  });

  it("a successful delete returns to the same range", async () => {
    stubBackend();
    renderApp([RANGE]);
    await openGulyasEditor();
    await userEvent.click(screen.getByRole("button", { name: "Törlés" }));
    await userEvent.click(screen.getByRole("button", { name: "Igen, törlöm" }));

    await planLoaded();
    expect(where()).toBe(RANGE);
    expect(calls).toContain("DELETE /api/recipes/1");
    expect(cardNames()[0]).toMatch(/, márc\. 10\.$/);
  });

  it("a delete answered 404 (already gone) returns to the same range", async () => {
    let release!: () => void;
    stubBackend({ deleteStatus: 404, holdDelete: new Promise<void>((r) => (release = r)) });
    renderApp([RANGE]);
    await openGulyasEditor();
    await userEvent.click(screen.getByRole("button", { name: "Törlés" }));
    await userEvent.click(screen.getByRole("button", { name: "Igen, törlöm" }));
    expect(where()).toBe("/etelek/1");
    await act(async () => release());

    await planLoaded();
    expect(where()).toBe(RANGE);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a delete refused because the dish is in use stays in the editor with the way back to the plan", async () => {
    stubBackend({
      deleteStatus: 409,
      deleteBody: { detail: { code: "dish_in_use", items: [{ id: 1, name: "Gulyásleves", dates: ["2030-03-11"] }] } },
    });
    renderApp([RANGE]);
    await openGulyasEditor();
    await userEvent.click(screen.getByRole("button", { name: "Törlés" }));
    await userEvent.click(screen.getByRole("button", { name: "Igen, törlöm" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Nem törölhető");
    expect(where()).toBe("/etelek/1");
    await userEvent.click(screen.getByRole("link", { name: "Vissza a tervhez" }));
    await expectBackOnRange();
  });
});

describe("DishEditPage: other ways in still go back to the dish list", () => {
  it("from the dish list: back link and save go to /etelek", async () => {
    stubBackend();
    renderApp([RANGE, "/etelek"], 1);
    await userEvent.click(await screen.findByRole("link", { name: /Gulyásleves/ }));
    await editorLoaded();
    expect(screen.getByRole("link", { name: "Vissza az ételekhez" })).toHaveAttribute("href", "/etelek");
    expect(screen.queryByRole("link", { name: "Vissza a tervhez" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(where()).toBe("/etelek");
  });

  it("opened directly, or with a state that is not a plan path, it goes to /etelek", async () => {
    for (const entry of [
      "/etelek/1",
      { pathname: "/etelek/1", state: { from: "//evil.example/" } },
      { pathname: "/etelek/1", state: { from: "https://evil.example/" } },
      // Changed by M3 feature 8 (was "/bevasarlas", now a valid way back): a look-alike path.
      { pathname: "/etelek/1", state: { from: "/bevasarlas/1" } },
    ]) {
      stubBackend();
      const view = renderApp([entry]);
      await editorLoaded();
      expect(screen.getByRole("link", { name: "Vissza az ételekhez" })).toHaveAttribute("href", "/etelek");
      await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
      expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
      expect(where()).toBe("/etelek");
      view.unmount();
      vi.unstubAllGlobals();
    }
  });
});
