// Spec: docs/milestones/01-meal-planner/14-meals-setting-ui.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday; the default range is 03-06 … 03-10
const MA = "Ma · szerda, márc. 6.";

interface Item {
  id: string;
  name: string;
}
const DEFAULT_MEALS: Item[] = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];
const DISHES = [{ id: 1, title: "Gulyásleves", servings: 4, ingredient_count: 0, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none" }];

interface Slot {
  date: string;
  meal: string;
  not_cooking: boolean;
  entries: { leftover: boolean; dish: number | null; servings: number | null; cook: string | null }[];
}
const placed = (date: string, meal: string): Slot => ({
  date,
  meal,
  not_cooking: false,
  entries: [{ leftover: false, dish: 1, servings: null, cook: null }],
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// An in-memory backend for the meals setting (feature 1 + 4 rules): PUT replaces the list, assigns
// m_<n> ids to new meals, and answers 409 meal_in_use when a removed meal has a slot on TODAY or later.
let meals: Item[];
let slots: Slot[];
let mealPuts: unknown[];
let recipeGets: number;
let nextId: number;

function stubBackend(opts: { slots?: Slot[]; putFails?: boolean } = {}) {
  meals = DEFAULT_MEALS.map((m) => ({ ...m }));
  slots = opts.slots ?? [];
  mealPuts = [];
  recipeGets = 0;
  nextId = 1;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(meals);
        if (url === "/api/settings/team") return json([{ id: "me", name: "Én" }]);
        if (url === "/api/recipes") {
          recipeGets += 1;
          return json(DISHES);
        }
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) {
          const ids = new Set(meals.map((x) => x.id));
          return json(slots.filter((s) => s.date >= m[1] && s.date <= m[2] && ids.has(s.meal)));
        }
        return json({ detail: "not_found" }, 404);
      }
      if (method === "PUT" && url === "/api/settings/meals") {
        const body = JSON.parse(String(init?.body)) as { id: string | null; name: string }[];
        mealPuts.push(body);
        if (opts.putFails) return json({ detail: "boom" }, 500);
        const kept = new Set(body.map((b) => b.id));
        const items = meals
          .filter((m) => !kept.has(m.id))
          .map((m) => ({
            id: m.id,
            name: m.name,
            dates: [...new Set(slots.filter((s) => s.meal === m.id && s.date >= TODAY).map((s) => s.date))].sort(),
          }))
          .filter((i) => i.dates.length > 0);
        if (items.length) return json({ detail: { code: "meal_in_use", items } }, 409);
        meals = body.map((b) => ({ id: b.id ?? `m_${String(nextId++).padStart(8, "0")}`, name: b.name.trim() }));
        return json(meals);
      }
      return json({ detail: "unexpected" }, 405);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPlan() {
  return render(
    <MemoryRouter>
      <PlanPage today={TODAY} />
    </MemoryRouter>,
  );
}
async function loaded() {
  await screen.findAllByRole("region");
}
function cards() {
  return within(screen.getByTestId("plan-days")).getAllByRole("region");
}
function rowNames(cardEl: HTMLElement) {
  return within(cardEl)
    .getAllByRole("group")
    .map((g) => g.getAttribute("aria-label"));
}
async function openMeals(count = 5) {
  await userEvent.click(screen.getByRole("button", { name: `Étkezések (${count})` }));
  return screen.getByRole("dialog", { name: "Étkezések" });
}
function names(dlg: HTMLElement) {
  return within(dlg)
    .getAllByRole("textbox")
    .map((i) => (i as HTMLInputElement).value);
}
function nameInput(dlg: HTMLElement, n: number) {
  return within(dlg).getByRole("textbox", { name: `Étkezés neve (${n}.)` });
}

describe("PlanPage: meals setting sheet", () => {
  it("opens from the header button with the meals in order, and Mégse or Escape closes it without saving", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    expect(within(dlg).getByRole("heading", { name: "Étkezések" })).toBeInTheDocument();
    expect(names(dlg)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
    expect(within(dlg).getByRole("button", { name: "Feljebb: Reggeli" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Lejjebb: Reggeli" })).toBeEnabled();
    expect(within(dlg).getByRole("button", { name: "Lejjebb: Vacsora" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Törlés: Ebéd" })).toBeEnabled();

    await userEvent.clear(nameInput(dlg, 1));
    await userEvent.type(nameInput(dlg, 1), "Reggel");
    await userEvent.click(within(dlg).getByRole("button", { name: "Mégse" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    const again = await openMeals();
    expect(names(again)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]); // the draft was dropped
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mealPuts).toEqual([]);
    expect(rowNames(cards()[0])).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
  });

  it("renames and reorders: the PUT sends the whole list, every day's rows follow, and a reload keeps them", async () => {
    stubBackend();
    const first = renderPlan();
    await loaded();
    const dlg = await openMeals();
    await userEvent.clear(nameInput(dlg, 2));
    await userEvent.type(nameInput(dlg, 2), "Délelőtti");
    await userEvent.click(within(dlg).getByRole("button", { name: "Feljebb: Vacsora" }));
    expect(names(dlg)).toEqual(["Reggeli", "Délelőtti", "Ebéd", "Vacsora", "Uzsonna"]);
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));

    expect(mealPuts).toEqual([
      [
        { id: "reggeli", name: "Reggeli" },
        { id: "tizorai", name: "Délelőtti" },
        { id: "ebed", name: "Ebéd" },
        { id: "vacsora", name: "Vacsora" },
        { id: "uzsonna", name: "Uzsonna" },
      ],
    ]);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const order = ["Reggeli", "Délelőtti", "Ebéd", "Vacsora", "Uzsonna"];
    expect(cards()).toHaveLength(5);
    for (const c of cards()) expect(rowNames(c)).toEqual(order);
    expect(recipeGets).toBe(1); // nothing removed, so the dishes are not reloaded

    first.unmount();
    renderPlan();
    await loaded();
    for (const c of cards()) expect(rowNames(c)).toEqual(order);
  });

  it("adds a meal: a row on every day and a new count on the button", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    await userEvent.click(within(dlg).getByRole("button", { name: "+ Új étkezés" }));
    const added = nameInput(dlg, 6);
    expect(added).toHaveValue("");
    expect(added).toHaveFocus();
    await userEvent.type(added, " Éjféli nasi ");
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));

    expect((mealPuts[0] as unknown[]).at(-1)).toEqual({ id: null, name: "Éjféli nasi" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    for (const c of cards()) expect(rowNames(c)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora", "Éjféli nasi"]);
    expect(within(cards()[0]).getByText("0/6")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Étkezések (6)" })).toBeInTheDocument();
  });

  it("removes an unused meal: its row goes from every day and the dishes are reloaded", async () => {
    stubBackend({ slots: [placed("2030-03-01", "tizorai")] }); // a past slot does not block
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    await userEvent.click(within(dlg).getByRole("button", { name: "Törlés: Tízórai" }));
    expect(names(dlg)).toEqual(["Reggeli", "Ebéd", "Uzsonna", "Vacsora"]);
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    for (const c of cards()) expect(rowNames(c)).toEqual(["Reggeli", "Ebéd", "Uzsonna", "Vacsora"]);
    expect(screen.getByRole("button", { name: "Étkezések (4)" })).toBeInTheDocument();
    await vi.waitFor(() => expect(recipeGets).toBe(2));
  });

  it("explains why a meal used on an active day can't be removed, puts it back, and saves nothing", async () => {
    stubBackend({ slots: [placed(TODAY, "ebed"), placed("2030-03-09", "ebed")] });
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    await userEvent.clear(nameInput(dlg, 1));
    await userEvent.type(nameInput(dlg, 1), "Reggel");
    await userEvent.click(within(dlg).getByRole("button", { name: "Törlés: Ebéd" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));

    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Nem mentettem: a tervben használt étkezést nem lehet törölni.");
    expect(screen.getByRole("dialog", { name: "Étkezések" })).toBe(dlg);
    // Ebéd is back in its place with the reason; the rename stays in the draft.
    expect(names(dlg)).toEqual(["Reggel", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
    expect(within(dlg).getByText("Nem törölhető, mert be van tervezve: márc. 6., márc. 9.")).toBeInTheDocument();
    // Nothing was saved: the plan still shows the old names and today's Ebéd row.
    expect(rowNames(cards()[0])).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
    expect(within(screen.getByRole("region", { name: MA })).getByText("1/5")).toBeInTheDocument();

    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));
    expect(mealPuts).toHaveLength(2);
    expect(mealPuts[1]).toEqual([
      { id: "reggeli", name: "Reggel" },
      { id: "tizorai", name: "Tízórai" },
      { id: "ebed", name: "Ebéd" },
      { id: "uzsonna", name: "Uzsonna" },
      { id: "vacsora", name: "Vacsora" },
    ]);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rowNames(cards()[0])).toEqual(["Reggel", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
  });

  it("asks for a name before saving and never removes the last meal", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    await userEvent.clear(nameInput(dlg, 3));
    await userEvent.type(nameInput(dlg, 3), "   ");
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));
    expect(within(dlg).getByRole("alert")).toHaveTextContent("Minden étkezésnek kell név.");
    expect(mealPuts).toEqual([]);

    for (const name of ["Reggeli", "Tízórai", "Uzsonna", "Vacsora"]) {
      await userEvent.click(within(dlg).getByRole("button", { name: `Törlés: ${name}` }));
    }
    expect(names(dlg)).toEqual(["   "]);
    expect(within(dlg).getByRole("button", { name: /^Törlés: / })).toBeDisabled();
  });

  it("shows an error and keeps the sheet and the plan when saving fails", async () => {
    stubBackend({ putFails: true });
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    await userEvent.click(within(dlg).getByRole("button", { name: "Lejjebb: Reggeli" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Az étkezéseket nem sikerült menteni.");
    expect(names(dlg)).toEqual(["Tízórai", "Reggeli", "Ebéd", "Uzsonna", "Vacsora"]);
    expect(within(dlg).getByRole("button", { name: "Mentés" })).toBeEnabled();
    expect(rowNames(cards()[0])).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
  });
});
