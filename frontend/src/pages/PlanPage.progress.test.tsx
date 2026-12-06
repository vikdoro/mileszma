// Spec: docs/milestones/01-meal-planner/16-progress-summary.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const HOLNAP = "Holnap · csütörtök, márc. 7.";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];
const ONE = [{ id: "me", name: "Én" }];

function dish(id: number, title: string, side = "none", meals: string[] = []) {
  return { id, title, servings: 4, ingredient_count: 0, updated_at: "2030-01-01T00:00:00Z", meals, side };
}
const DISHES = [
  dish(1, "Gulyásleves"),
  dish(2, "Lecsó"),
  dish(3, "Rizs", "is_side"),
  dish(4, "Pörkölt", "needs_side", ["ebed", "vacsora"]),
  dish(5, "Palacsinta", "none", ["reggeli", "uzsonna", "vacsora"]),
  dish(6, "Rakott krumpli"),
  dish(7, "Tükörtojás", "none", ["reggeli"]),
];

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

// An in-memory backend: PUT replaces a slot (an empty one is removed), GET /api/plan reads a range.
let store: Map<string, Slot>;

function stubBackend(opts: { slots?: Slot[] } = {}) {
  store = new Map((opts.slots ?? []).map((s) => [`${s.date}|${s.meal}`, s]));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(ONE);
        if (url === "/api/recipes") return json(DISHES);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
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
function card(name: string) {
  return within(screen.getByTestId("plan-days")).getByRole("region", { name });
}
function row(cardName: string, meal: string) {
  return within(card(cardName)).getByRole("group", { name: meal });
}
function addButton(cardName: string, meal: string) {
  return within(row(cardName, meal)).getByRole("button", { name: /: étel hozzáadása$/ });
}
async function openPicker(cardName: string, meal: string) {
  await userEvent.click(addButton(cardName, meal));
  return screen.getByRole("dialog");
}

const MARK_ONE = "Nem főzök ekkor (házon kívül, maradék…)";

// Default range 2030-03-06..10 (5 days × 5 meals = 25 slots). Three planned slots in it,
// using dishes 1 and 2 (the leftovers entry of dish 6 makes its slot planned but is not a dish);
// one more planned slot with dish 4 on 2030-03-16, outside the default range.
const SLOTS = [
  slot("2030-03-06", "ebed", [place(1), place(2)]),
  slot("2030-03-07", "vacsora", [], true),
  slot("2030-03-09", "reggeli", [leftover(6)]),
  slot("2030-03-16", "ebed", [place(4)]),
];

const summary = () => screen.getByTestId("plan-summary");
async function expectSummary(text: string) {
  await waitFor(() => expect(summary().textContent).toBe(text));
}

describe("PlanPage: progress summary", () => {
  it("shows planned slots out of all slots and the number of different dishes", async () => {
    stubBackend({ slots: SLOTS });
    renderPlan();
    await loaded();
    await expectSummary("3 / 25 étkezés megtervezve · 2 különböző étel");
    expect(within(summary()).getByText("3 / 25").tagName).toBe("B");
  });

  it("sits between the range bar and the day cards, outside the header row", async () => {
    stubBackend({ slots: SLOTS });
    renderPlan();
    await loaded();
    const s = summary();
    expect(screen.getByTestId("plan-days").contains(s)).toBe(false);
    expect(s.compareDocumentPosition(screen.getByTestId("plan-days")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mától" }).compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(s.closest("h1")).toBeNull();
  });

  it("is not shown while loading, and shows zeros for an empty plan", async () => {
    stubBackend();
    renderPlan();
    expect(screen.queryByTestId("plan-summary")).toBeNull();
    await loaded();
    await expectSummary("0 / 25 étkezés megtervezve · 0 különböző étel");
  });

  it("updates when the range changes", async () => {
    stubBackend({ slots: SLOTS });
    renderPlan();
    await loaded();
    await expectSummary("3 / 25 étkezés megtervezve · 2 különböző étel");
    await userEvent.click(screen.getByRole("button", { name: "3 nap" }));
    await expectSummary("2 / 15 étkezés megtervezve · 2 különböző étel");
    await userEvent.click(screen.getByRole("button", { name: "14 nap" }));
    await expectSummary("4 / 70 étkezés megtervezve · 3 különböző étel");
  });

  it("updates when a dish is added to a slot", async () => {
    stubBackend({ slots: SLOTS });
    renderPlan();
    await loaded();
    const dlg = await openPicker(HOLNAP, "Reggeli");
    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Étel keresése" }), "palacs");
    await userEvent.click(within(within(dlg).getByRole("group", { name: "Összes étel" })).getByRole("button", { name: "Palacsinta" }));
    await expectSummary("4 / 25 étkezés megtervezve · 3 különböző étel");
  });

  it("updates when a dish is removed and when a slot is marked not cooking", async () => {
    stubBackend({ slots: SLOTS });
    renderPlan();
    await loaded();
    await userEvent.click(within(row(MA, "Ebéd")).getByText("Lecsó"));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Eltávolítás innen" }));
    await expectSummary("3 / 25 étkezés megtervezve · 1 különböző étel");
    const dlg = await openPicker(HOLNAP, "Ebéd");
    await userEvent.click(within(dlg).getByRole("button", { name: MARK_ONE }));
    await expectSummary("4 / 25 étkezés megtervezve · 1 különböző étel");
  });
});
