// Spec: docs/milestones/01-meal-planner/14-meals-setting-ui.md
// Also: docs/milestones/02-dishes-and-ingredients/01-settings-sheet-fixes.md (saves that end after the sheet was closed)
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
let release: () => void;

function stubBackend(opts: { slots?: Slot[]; putFails?: boolean; hold?: boolean } = {}) {
  meals = DEFAULT_MEALS.map((m) => ({ ...m }));
  slots = opts.slots ?? [];
  mealPuts = [];
  recipeGets = 0;
  nextId = 1;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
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
        if (opts.hold) await gate;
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
// The rows and the add button are locked, Mentés reads Mentés… and is disabled; Mégse and Bezárás still work.
function expectLocked(dlg: HTMLElement) {
  expect(within(dlg).getByRole("button", { name: "Mentés…" })).toBeDisabled();
  for (const input of within(dlg).getAllByRole("textbox")) expect(input).toHaveAttribute("readonly");
  for (const b of within(dlg).getAllByRole("button", { name: /^(Feljebb|Lejjebb|Törlés): / })) expect(b).toBeDisabled();
  expect(within(dlg).getByRole("button", { name: "+ Új étkezés" })).toBeDisabled();
  expect(within(dlg).getByRole("button", { name: "Mégse" })).toBeEnabled();
  expect(within(dlg).getByRole("button", { name: "Bezárás" })).toBeEnabled();
}
function expectUnlocked(dlg: HTMLElement) {
  expect(within(dlg).getByRole("button", { name: "Mentés" })).toBeEnabled();
  for (const input of within(dlg).getAllByRole("textbox")) expect(input).not.toHaveAttribute("readonly");
  expect(within(dlg).getByRole("button", { name: "Lejjebb: Reggeli" })).toBeEnabled();
  expect(within(dlg).getByRole("button", { name: "+ Új étkezés" })).toBeEnabled();
}
async function addSixth(dlg: HTMLElement) {
  await userEvent.click(within(dlg).getByRole("button", { name: "+ Új étkezés" }));
  await userEvent.type(nameInput(dlg, 6), "Éjféli nasi");
  await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));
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

  it("locks the rows while saving, so no edit is lost, and can be closed mid-save", async () => {
    stubBackend({ hold: true });
    renderPlan();
    await loaded();
    const dlg = await openMeals();
    await addSixth(dlg);

    expect(mealPuts).toHaveLength(1);
    expectLocked(dlg);
    await userEvent.type(nameInput(dlg, 1), "x");
    expect(nameInput(dlg, 1)).toHaveValue("Reggeli");
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés…" }));
    expect(mealPuts).toHaveLength(1);

    await userEvent.click(within(dlg).getByRole("button", { name: "Mégse" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Étkezések (5)" })).toBeInTheDocument();

    release();
    expect(await screen.findByRole("button", { name: "Étkezések (6)" })).toBeInTheDocument();
    for (const c of cards()) expect(rowNames(c)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora", "Éjféli nasi"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a save that ends after the sheet was closed and reopened leaves the reopened sheet open, locked until then, then on the saved list", async () => {
    stubBackend({ hold: true });
    renderPlan();
    await loaded();
    const first = await openMeals();
    await addSixth(first);
    await userEvent.click(within(first).getByRole("button", { name: "Mégse" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    const again = await openMeals(5);
    expect(names(again)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
    expectLocked(again);

    release();
    expect(await screen.findByRole("button", { name: "Étkezések (6)" })).toBeInTheDocument();
    const dlg = screen.getByRole("dialog", { name: "Étkezések" });
    await vi.waitFor(() => expect(names(dlg)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora", "Éjféli nasi"]));
    expectUnlocked(dlg);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mealPuts).toHaveLength(1);

    await userEvent.click(within(dlg).getByRole("button", { name: "Lejjebb: Reggeli" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));
    expect(mealPuts[1]).toEqual([
      { id: "tizorai", name: "Tízórai" },
      { id: "reggeli", name: "Reggeli" },
      { id: "ebed", name: "Ebéd" },
      { id: "uzsonna", name: "Uzsonna" },
      { id: "vacsora", name: "Vacsora" },
      { id: "m_00000001", name: "Éjféli nasi" },
    ]);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rowNames(cards()[0])).toEqual(["Tízórai", "Reggeli", "Ebéd", "Uzsonna", "Vacsora", "Éjféli nasi"]);
  });

  it("a refused save that ends after the sheet was reopened leaves it open and unlocked on the unchanged list, without a message", async () => {
    stubBackend({ hold: true, slots: [placed(TODAY, "ebed")] });
    renderPlan();
    await loaded();
    const first = await openMeals();
    await userEvent.click(within(first).getByRole("button", { name: "Törlés: Ebéd" }));
    await userEvent.click(within(first).getByRole("button", { name: "Mentés" }));
    await userEvent.click(within(first).getByRole("button", { name: "Bezárás" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    const again = await openMeals(5);
    expectLocked(again);

    release();
    await vi.waitFor(() => expect(within(again).getByRole("button", { name: "Mentés" })).toBeEnabled());
    expect(screen.getByRole("dialog", { name: "Étkezések" })).toBe(again);
    expect(names(again)).toEqual(["Reggeli", "Tízórai", "Ebéd", "Uzsonna", "Vacsora"]);
    expectUnlocked(again);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(again).queryByText(/Nem törölhető/)).toBeNull();
    expect(screen.getByRole("button", { name: "Étkezések (5)" })).toBeInTheDocument();
    expect(mealPuts).toHaveLength(1);
  });

  it("a meals save that ends while the team sheet is open neither locks nor closes it", async () => {
    stubBackend({ hold: true });
    renderPlan();
    await loaded();
    const first = await openMeals();
    await addSixth(first);
    await userEvent.click(within(first).getByRole("button", { name: "Mégse" }));

    await userEvent.click(screen.getByRole("button", { name: "Csapat (1)" }));
    const team = screen.getByRole("dialog", { name: "Csapat" });
    expect(within(team).getByRole("button", { name: "Mentés" })).toBeEnabled();
    expect(within(team).getByRole("textbox")).not.toHaveAttribute("readonly");

    release();
    expect(await screen.findByRole("button", { name: "Étkezések (6)" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Csapat" })).toBe(team);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
