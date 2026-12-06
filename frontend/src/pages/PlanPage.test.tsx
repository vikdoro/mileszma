// Spec: docs/milestones/01-meal-planner/08-plan-view-and-date-range.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday

const DEFAULT_MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];
const ONE = [{ id: "me", name: "Én" }];
const TWO = [
  { id: "me", name: "Én" },
  { id: "p_anna", name: "Anna" },
];

function summary(id: number, title: string, servings = 4) {
  return { id, title, servings, ingredient_count: 0, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none" };
}
const DISHES = [summary(1, "Gulyásleves"), summary(2, "Lecsó"), summary(3, "Rizs", 2)];

interface Entry {
  leftover: boolean;
  dish: number | null;
  servings: number | null;
  cook: string | null;
}
interface Slot {
  date: string;
  meal: string;
  not_cooking: boolean;
  entries: Entry[];
}

const place = (dish: number, over: Partial<Entry> = {}): Entry => ({ leftover: false, dish, servings: null, cook: null, ...over });
const leftover = (dish: number | null): Entry => ({ leftover: true, dish, servings: null, cook: null });
const slot = (date: string, meal: string, entries: Entry[], not_cooking = false): Slot => ({ date, meal, not_cooking, entries });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let calls: string[] = [];

function stubBackend(opts: { meals?: unknown[]; team?: unknown[]; slots?: Slot[]; planFails?: boolean } = {}) {
  const slots = opts.slots ?? [];
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      if (method !== "GET") return json({ detail: "unexpected" }, 405);
      if (url === "/api/settings/meals") return json(opts.meals ?? DEFAULT_MEALS);
      if (url === "/api/settings/team") return json(opts.team ?? ONE);
      if (url === "/api/recipes") return json(DISHES);
      const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
      if (m) {
        if (opts.planFails) return json({ detail: "boom" }, 500);
        return json(slots.filter((s) => s.date >= m[1] && s.date <= m[2]));
      }
      return json({ detail: "not_found" }, 404);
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

function cards() {
  return within(screen.getByTestId("plan-days")).getAllByRole("region");
}
function cardNames() {
  return cards().map((c) => c.getAttribute("aria-label"));
}
function card(name: string) {
  return within(screen.getByTestId("plan-days")).getByRole("region", { name });
}
function row(cardName: string, meal: string) {
  return within(card(cardName)).getByRole("group", { name: meal });
}
async function loaded() {
  await screen.findAllByRole("region");
}
const preset = (n: number) => screen.getByRole("button", { name: `${n} nap` });
const startInput = () => screen.getByLabelText("Első nap");
const endInput = () => screen.getByLabelText("Utolsó nap");

const FIRST_FIVE = [
  "Ma · szerda, márc. 6.",
  "Holnap · csütörtök, márc. 7.",
  "péntek, márc. 8.",
  "szombat, márc. 9.",
  "vasárnap, márc. 10.",
];

describe("PlanPage: days and range", () => {
  it("shows five days from today, today highlighted, 5 nap pressed, in an auto-fill grid", async () => {
    stubBackend();
    renderPlan();
    expect(screen.getByRole("heading", { level: 1, name: "Étkezésterv" })).toBeInTheDocument();
    await loaded();
    expect(cardNames()).toEqual(FIRST_FIVE);
    expect(cards()[0]).toHaveAttribute("aria-current", "date");
    for (const c of cards().slice(1)) expect(c).not.toHaveAttribute("aria-current");
    expect(startInput()).toHaveValue("2030-03-06");
    expect(endInput()).toHaveValue("2030-03-10");
    expect(preset(5)).toHaveAttribute("aria-pressed", "true");
    for (const n of [3, 7, 14]) expect(preset(n)).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Mától" })).toBeInTheDocument();
    expect(calls).toContain("GET /api/plan?start=2030-03-06&end=2030-03-10");
    expect(calls).toContain("GET /api/settings/meals");
    expect(calls).toContain("GET /api/settings/team");
    expect(calls).toContain("GET /api/recipes");
    const grid = screen.getByTestId("plan-days");
    expect(grid.className).toMatch(/\bgrid\b/);
    expect(grid.className).toContain("grid-cols-[repeat(auto-fill,minmax(310px,1fr))]");
  });

  it("shows one row per meal from the settings, in their order", async () => {
    stubBackend({
      meals: [
        { id: "vacsora", name: "Vacsora" },
        { id: "reggeli", name: "Reggeli" },
        { id: "ebed", name: "Ebédke" },
      ],
    });
    renderPlan();
    await loaded();
    for (const c of cards()) {
      expect(within(c).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Vacsora", "Reggeli", "Ebédke"]);
    }
  });

  it("the 14-day preset shows fourteen days and loads them", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    await userEvent.click(preset(14));
    expect(cards()).toHaveLength(14);
    expect(cardNames()[13]).toBe("kedd, márc. 19.");
    expect(endInput()).toHaveValue("2030-03-19");
    expect(preset(14)).toHaveAttribute("aria-pressed", "true");
    expect(preset(5)).toHaveAttribute("aria-pressed", "false");
    expect(calls).toContain("GET /api/plan?start=2030-03-06&end=2030-03-19");
  });

  it("the 3-day preset shows three days", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    await userEvent.click(preset(3));
    expect(cardNames()).toEqual(FIRST_FIVE.slice(0, 3));
    expect(endInput()).toHaveValue("2030-03-08");
  });

  it("an earlier start date keeps five days and shows past days with their slots", async () => {
    stubBackend({ slots: [slot("2030-03-04", "reggeli", [place(2)])] });
    renderPlan();
    await loaded();
    fireEvent.change(startInput(), { target: { value: "2030-03-04" } });
    expect(cardNames()).toEqual([
      "hétfő, márc. 4.",
      "Tegnap · kedd, márc. 5.",
      "Ma · szerda, márc. 6.",
      "Holnap · csütörtök, márc. 7.",
      "péntek, márc. 8.",
    ]);
    expect(cards()[2]).toHaveAttribute("aria-current", "date");
    expect(endInput()).toHaveValue("2030-03-08");
    expect(await within(row("hétfő, márc. 4.", "Reggeli")).findByText("Lecsó")).toBeInTheDocument();
    expect(calls).toContain("GET /api/plan?start=2030-03-04&end=2030-03-08");
  });

  it("a later end date lengthens the range and unpresses the presets", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    fireEvent.change(endInput(), { target: { value: "2030-03-14" } });
    expect(cards()).toHaveLength(9);
    for (const n of [3, 5, 7, 14]) expect(preset(n)).toHaveAttribute("aria-pressed", "false");
    expect(calls).toContain("GET /api/plan?start=2030-03-06&end=2030-03-14");
  });

  it("an end date before the start gives one day, and an empty value is ignored", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    fireEvent.change(endInput(), { target: { value: "" } });
    expect(cards()).toHaveLength(5);
    fireEvent.change(endInput(), { target: { value: "2030-03-01" } });
    expect(cardNames()).toEqual(["Ma · szerda, márc. 6."]);
    expect(endInput()).toHaveValue("2030-03-06");
  });

  it("clamps the range to 31 days", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    fireEvent.change(endInput(), { target: { value: "2030-06-01" } });
    expect(cards()).toHaveLength(31);
    expect(endInput()).toHaveValue("2030-04-05");
  });

  it("Mától returns to today and keeps the number of days", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    await userEvent.click(preset(7));
    fireEvent.change(startInput(), { target: { value: "2030-02-20" } });
    expect(cardNames()[0]).toBe("szerda, febr. 20.");
    await userEvent.click(screen.getByRole("button", { name: "Mától" }));
    expect(cards()).toHaveLength(7);
    expect(cardNames()[0]).toBe("Ma · szerda, márc. 6.");
    expect(startInput()).toHaveValue("2030-03-06");
    expect(endInput()).toHaveValue("2030-03-12");
  });
});

describe("PlanPage: saved slots", () => {
  it("shows placements in the right card and row, with overrides on the chip", async () => {
    stubBackend({
      team: TWO,
      slots: [
        slot("2030-03-06", "ebed", [place(1, { servings: 6, cook: "p_anna" }), place(2)]),
        slot("2030-03-07", "vacsora", [place(3, { servings: 3 })]),
        slot("2030-03-08", "reggeli", [place(2, { cook: "p_anna" })]),
      ],
    });
    renderPlan();
    await loaded();
    const ebed = row("Ma · szerda, márc. 6.", "Ebéd");
    const gulyas = (await within(ebed).findByText("Gulyásleves")).closest("[data-kind]")!;
    expect(gulyas).toHaveAttribute("data-kind", "dish");
    expect(within(gulyas as HTMLElement).getByText("6 adag · Anna")).toBeInTheDocument();
    const lecso = within(ebed).getByText("Lecsó").closest("[data-kind]")!;
    expect(lecso).toHaveAttribute("data-kind", "dish");
    expect(lecso.textContent).toBe("Lecsó");
    // Chips keep the API order.
    expect([...ebed.querySelectorAll("[data-kind]")].map((c) => c.getAttribute("data-kind"))).toEqual(["dish", "dish"]);
    expect(ebed.querySelectorAll("[data-kind]")[0]).toBe(gulyas);

    const rizs = within(row("Holnap · csütörtök, márc. 7.", "Vacsora")).getByText("Rizs").closest("[data-kind]")!;
    expect(within(rizs as HTMLElement).getByText("3 adag")).toBeInTheDocument();
    const lecso2 = within(row("péntek, márc. 8.", "Reggeli")).getByText("Lecsó").closest("[data-kind]")!;
    expect(within(lecso2 as HTMLElement).getByText("Anna")).toBeInTheDocument();

    // Nothing leaks into other rows or days.
    expect(within(row("Ma · szerda, márc. 6.", "Reggeli")).queryByText("Gulyásleves")).toBeNull();
    expect(within(card("szombat, márc. 9.")).queryAllByText(/Gulyásleves|Lecsó|Rizs/)).toHaveLength(0);
    // No editing controls in this feature.
    expect(within(screen.getByTestId("plan-days")).queryAllByRole("button")).toHaveLength(0);
  });

  it("shows leftovers differently from cooked dishes", async () => {
    stubBackend({ slots: [slot("2030-03-07", "ebed", [leftover(1), place(2), leftover(null)])] });
    renderPlan();
    await loaded();
    const ebed = row("Holnap · csütörtök, márc. 7.", "Ebéd");
    await within(ebed).findByText("Lecsó");
    const chips = [...ebed.querySelectorAll("[data-kind]")];
    expect(chips.map((c) => c.getAttribute("data-kind"))).toEqual(["leftover", "dish", "leftover"]);
    expect(chips[0].textContent).toBe("Maradék: Gulyásleves");
    expect(chips[1].textContent).toBe("Lecsó");
    expect(chips[2].textContent).toBe("Maradék");
    expect(chips[0].className).not.toBe(chips[1].className);
  });

  it("labels a not-cooking slot by team size", async () => {
    const slots = [slot("2030-03-06", "vacsora", [], true)];
    stubBackend({ team: ONE, slots });
    const first = renderPlan();
    await loaded();
    expect(await within(row("Ma · szerda, márc. 6.", "Vacsora")).findByText("Nem főzök")).toBeInTheDocument();
    expect(screen.queryByText("Nem főzünk")).toBeNull();
    first.unmount();
    vi.unstubAllGlobals();

    stubBackend({ team: TWO, slots });
    renderPlan();
    await loaded();
    expect(await within(row("Ma · szerda, márc. 6.", "Vacsora")).findByText("Nem főzünk")).toBeInTheDocument();
    expect(screen.queryByText("Nem főzök")).toBeNull();
  });

  it("counts planned rows per day", async () => {
    stubBackend({
      slots: [
        slot("2030-03-06", "reggeli", [place(1)]),
        slot("2030-03-06", "ebed", [leftover(null)]),
        slot("2030-03-06", "vacsora", [], true),
        ...DEFAULT_MEALS.map((m) => slot("2030-03-07", m.id, [place(2)])),
      ],
    });
    renderPlan();
    await loaded();
    expect(await within(card("Ma · szerda, márc. 6.")).findByText("3/5")).toBeInTheDocument();
    expect(within(card("Holnap · csütörtök, márc. 7.")).getByText("5/5")).toBeInTheDocument();
    expect(within(card("péntek, márc. 8.")).getByText("0/5")).toBeInTheDocument();
  });

  it("shows an unknown dish id as Ismeretlen étel", async () => {
    stubBackend({ slots: [slot("2030-03-06", "ebed", [place(99)])] });
    renderPlan();
    await loaded();
    expect(await within(row("Ma · szerda, márc. 6.", "Ebéd")).findByText("Ismeretlen étel")).toBeInTheDocument();
  });

  it("shows an error when the plan can't be loaded", async () => {
    stubBackend({ planFails: true });
    renderPlan();
    expect(await screen.findByRole("alert")).toHaveTextContent("A tervet nem sikerült betölteni.");
    expect(screen.getByRole("heading", { level: 1, name: "Étkezésterv" })).toBeInTheDocument();
    expect(startInput()).toBeInTheDocument();
  });
});
