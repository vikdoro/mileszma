// Spec: docs/milestones/03-kifli-order/08-dishes-without-ingredients-on-the-review.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { DishWithoutIngredients, RangeShoppingPlan, RangeShoppingRequest, ShoppingLine } from "../api/types";
import { AppNav } from "../components/AppNav";
import { DishEditPage } from "./DishEditPage";
import { DishesPage } from "./DishesPage";
import { ShoppingPage } from "./ShoppingPage";

const TODAY = "2030-03-06"; // a Wednesday
const RANGE_URL = "/bevasarlas?tol=2030-03-08&ig=2030-03-12";
const BLOCK = "Hozzávaló nélküli ételek";
const EXPLAIN = "Ezekhez nincs hozzávaló, ezért nem veszünk hozzájuk semmit.";
const EMPTY_TEXT = "Ezekre a napokra nincs mit venni.";

function line(over: Partial<ShoppingLine> = {}): ShoppingLine {
  return {
    product_id: 75933,
    name: "Tarka görög joghurt",
    image_url: null,
    price: 515,
    textual_amount: "400 g",
    pack: { amount: 400, unit: "g" },
    required: 500,
    unit: "g",
    packs: 2,
    leftover: 300,
    cost: 1030,
    warnings: [],
    uses: [],
    ...over,
  };
}

const RAKOTT: DishWithoutIngredients = { dish_id: 5, title: "Rakott krumpli", dates: ["2030-03-08", "2030-03-10"] };
const LECSO: DishWithoutIngredients = { dish_id: 7, title: "Lecsó", dates: ["2030-03-11"] };

const MEALS = [{ id: "ebed", name: "Ebéd" }];
const UPDATED = "2030-01-01T00:00:00Z";
const dish = (id: number, title: string) => ({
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

let rangeCalls: RangeShoppingRequest[];
let calls: string[];
// What the range endpoint answers: the plan's lines and home items, and the dishes without ingredients.
let lines: ShoppingLine[];
let homeItems: RangeShoppingPlan["home_items"];
let without: DishWithoutIngredients[];
let rangeStatus: number;
let rangeGate: Promise<void> | null;
let dishes: ReturnType<typeof dish>[];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  rangeCalls = [];
  calls = [];
  lines = [line()];
  homeItems = [];
  without = [RAKOTT];
  rangeStatus = 200;
  rangeGate = null;
  dishes = [dish(5, "Rakott krumpli"), dish(7, "Lecsó")];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      if (method === "POST" && url === "/api/shopping/range/plan") {
        rangeCalls.push(JSON.parse(String(init?.body)) as RangeShoppingRequest);
        if (rangeGate) await rangeGate;
        if (rangeStatus !== 200) return json({ detail: "boom" }, rangeStatus);
        const total = lines.reduce((s, l) => s + l.cost, 0);
        return json({ lines, home_items: homeItems, total_cost: total, dishes_without_ingredients: without, skipped_ordered: [] });
      }
      const r = url.match(/^\/api\/recipes\/(\d+)$/);
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json([{ id: "me", name: "Én" }]);
        if (url === "/api/kifli/status") return json({ connected: false });
        if (url === "/api/recipes")
          return json(dishes.map((d) => ({ id: d.id, title: d.title, servings: d.servings, ingredient_count: 0, updated_at: UPDATED, meals: [], side: "none" })));
        if (r) {
          const d = dishes.find((x) => x.id === Number(r[1]));
          return d ? json(d) : json({ detail: "recipe_not_found" }, 404);
        }
      }
      if (method === "PUT" && r) {
        const i = dishes.findIndex((x) => x.id === Number(r[1]));
        dishes[i] = { ...dishes[i], ...JSON.parse(String(init?.body)), id: dishes[i].id, updated_at: UPDATED };
        return json(dishes[i]);
      }
      if (method === "DELETE" && r) {
        dishes = dishes.filter((x) => x.id !== Number(r[1]));
        return new Response(null, { status: 204 });
      }
      return json({ detail: "unexpected" }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppNav today={TODAY} />
      <Probe />
      <Routes>
        <Route path="/bevasarlas" element={<ShoppingPage today={TODAY} />} />
        <Route path="/etelek" element={<DishesPage />} />
        <Route path="/etelek/:id" element={<DishEditPage />} />
        <Route path="/" element={<h1>Terv oldal</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const block = () => screen.getByRole("region", { name: BLOCK });
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
async function editorLoaded() {
  await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
}
async function blockLoaded() {
  return screen.findByRole("region", { name: BLOCK });
}

describe("ShoppingPage: dishes without ingredients", () => {
  it("lists each dish with its days and the explanation, above the review", async () => {
    without = [RAKOTT, LECSO];
    renderAt(RANGE_URL);
    const section = await blockLoaded();
    expect(within(section).getByRole("heading", { level: 2, name: BLOCK })).toBeInTheDocument();
    expect(within(section).getByText(EXPLAIN)).toBeInTheDocument();
    const items = within(within(section).getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    // In the backend's order, each with the short Hungarian dates.
    expect(within(items[0]).getByRole("link", { name: "Rakott krumpli" })).toHaveAttribute("href", "/etelek/5");
    expect(within(items[0]).getByText("márc. 8., márc. 10.")).toBeInTheDocument();
    expect(within(items[1]).getByRole("link", { name: "Lecsó" })).toHaveAttribute("href", "/etelek/7");
    expect(within(items[1]).getByText("márc. 11.")).toBeInTheDocument();
    // Above the review: the block comes before the first product card.
    const card = screen.getByRole("listitem", { name: "Tarka görög joghurt" });
    expect(section.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(EMPTY_TEXT)).toBeNull();
    await settle();
    expect(rangeCalls).toHaveLength(1);
  });

  it("shows no block when the range has no dish without ingredients", async () => {
    without = [];
    renderAt(RANGE_URL);
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: BLOCK })).toBeNull();
    expect(screen.queryByText(EXPLAIN)).toBeNull();
  });

  it("keeps the block when the plan has nothing to buy, with the empty message below it and no total", async () => {
    lines = [];
    renderAt(RANGE_URL);
    const section = await blockLoaded();
    const empty = screen.getByText(EMPTY_TEXT);
    expect(section.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Összesen")).toBeNull();
    expect(within(section).getByRole("link", { name: "Rakott krumpli" })).toBeInTheDocument();
  });

  it("shows the block beside home items when nothing is ordered from Kifli", async () => {
    lines = [];
    homeItems = [{ name: "Só", amount: null, unit: null, recipe_titles: ["Lecsó"] }];
    renderAt(RANGE_URL);
    await blockLoaded();
    expect(screen.getByText("Otthon megvan")).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_TEXT)).toBeNull();
  });

  it("shows no block while loading or after an error", async () => {
    let open!: () => void;
    rangeGate = new Promise<void>((r) => (open = r));
    renderAt(RANGE_URL);
    expect(screen.getByText("Betöltés…")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: BLOCK })).toBeNull();
    rangeStatus = 500;
    await act(async () => open());
    expect(await screen.findByRole("alert")).toHaveTextContent("A bevásárlást nem sikerült betölteni.");
    expect(screen.queryByRole("region", { name: BLOCK })).toBeNull();
  });

  it("shows exactly what the backend lists, a dish with an empty override included", async () => {
    // The backend decides (spec 02): a placement whose override is [] is listed even if the dish has ingredients.
    without = [{ dish_id: 9, title: "Pörkölt", dates: ["2030-03-12"] }];
    renderAt(RANGE_URL);
    const section = await blockLoaded();
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    expect(within(section).getByRole("link", { name: "Pörkölt" })).toHaveAttribute("href", "/etelek/9");
    expect(within(section).getByText("márc. 12.")).toBeInTheDocument();
  });

  it("gives each dish link a 40px touch target and lets long titles wrap", async () => {
    without = [{ dish_id: 5, title: "Nagyon hosszú nevű rakott krumpli tejföllel és kolbásszal", dates: ["2030-03-08"] }];
    renderAt(RANGE_URL);
    const section = await blockLoaded();
    const link = within(section).getByRole("link");
    expect(link.className).toMatch(/\bmin-h-10\b/);
    expect(link.className).toMatch(/\binline-flex\b/);
    expect(link.className).toMatch(/\bbreak-words\b/);
  });
});

describe("ShoppingPage: the editor round trip", () => {
  it("opens the editor with a way back to the same range", async () => {
    renderAt(RANGE_URL);
    await userEvent.click(within(await blockLoaded()).getByRole("link", { name: "Rakott krumpli" }));
    await editorLoaded();
    expect(where()).toBe("/etelek/5");
    expect(screen.getByRole("link", { name: "Vissza a bevásárláshoz" })).toHaveAttribute("href", RANGE_URL);
    expect(screen.queryByRole("link", { name: "Vissza az ételekhez" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Vissza a tervhez" })).toBeNull();
  });

  it("returns to the same range after saving, reloads the plan and drops a dish that got ingredients", async () => {
    renderAt(RANGE_URL);
    await userEvent.click(within(await blockLoaded()).getByRole("link", { name: "Rakott krumpli" }));
    await editorLoaded();
    without = []; // the dish has ingredients now
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(where()).toBe(RANGE_URL);
    expect(screen.getByLabelText("Első nap")).toHaveValue("2030-03-08");
    expect(screen.getByLabelText("Utolsó nap")).toHaveValue("2030-03-12");
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    await settle();
    expect(rangeCalls.map((c) => [c.start, c.end])).toEqual([
      ["2030-03-08", "2030-03-12"],
      ["2030-03-08", "2030-03-12"],
    ]);
    expect(screen.queryByRole("region", { name: BLOCK })).toBeNull();
    expect(calls).toContain("PUT /api/recipes/5");
  });

  it("returns to the same range from the editor's back link, without saving", async () => {
    renderAt(RANGE_URL);
    await userEvent.click(within(await blockLoaded()).getByRole("link", { name: "Rakott krumpli" }));
    await editorLoaded();
    await userEvent.click(screen.getByRole("link", { name: "Vissza a bevásárláshoz" }));
    expect(await blockLoaded()).toBeInTheDocument();
    expect(where()).toBe(RANGE_URL);
    expect(calls.filter((c) => c.startsWith("PUT "))).toEqual([]);
    await settle();
    expect(rangeCalls).toHaveLength(2);
  });

  it("returns to the same range after deleting the dish", async () => {
    renderAt(RANGE_URL);
    await userEvent.click(within(await blockLoaded()).getByRole("link", { name: "Rakott krumpli" }));
    await editorLoaded();
    without = [];
    await userEvent.click(screen.getByRole("button", { name: "Törlés" }));
    await userEvent.click(screen.getByRole("button", { name: "Igen, törlöm" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(where()).toBe(RANGE_URL);
    expect(calls).toContain("DELETE /api/recipes/5");
    await settle();
    expect(rangeCalls).toHaveLength(2);
    expect(screen.queryByRole("region", { name: BLOCK })).toBeNull();
  });

  it("carries the default range when the URL has none", async () => {
    renderAt("/bevasarlas");
    await userEvent.click(within(await blockLoaded()).getByRole("link", { name: "Rakott krumpli" }));
    await editorLoaded();
    expect(screen.getByRole("link", { name: "Vissza a bevásárláshoz" })).toHaveAttribute(
      "href",
      "/bevasarlas?tol=2030-03-06&ig=2030-03-10",
    );
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(where()).toBe("/bevasarlas?tol=2030-03-06&ig=2030-03-10");
  });

  it("carries a range changed on the page, not the one it was opened with", async () => {
    renderAt(RANGE_URL);
    await blockLoaded();
    const last = screen.getByLabelText("Utolsó nap");
    fireEvent.change(last, { target: { value: "2030-03-14" } });
    expect(where()).toBe("/bevasarlas?tol=2030-03-08&ig=2030-03-14");
    await userEvent.click(within(await blockLoaded()).getByRole("link", { name: "Rakott krumpli" }));
    await editorLoaded();
    expect(screen.getByRole("link", { name: "Vissza a bevásárláshoz" })).toHaveAttribute(
      "href",
      "/bevasarlas?tol=2030-03-08&ig=2030-03-14",
    );
  });
});
