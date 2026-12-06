// Spec: docs/milestones/01-meal-planner/11-not-cooking.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
const TWO = [
  { id: "me", name: "Én" },
  { id: "p_anna", name: "Anna" },
];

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
// `holdPut` keeps every PUT pending until `release()` is called.
let store: Map<string, Slot>;
let puts: { url: string; body: unknown }[];
let release: () => void;

function stubBackend(opts: { slots?: Slot[]; team?: typeof ONE; putFails?: boolean; holdPut?: boolean } = {}) {
  store = new Map((opts.slots ?? []).map((s) => [`${s.date}|${s.meal}`, s]));
  puts = [];
  let gate: Promise<void> = Promise.resolve();
  release = () => {};
  if (opts.holdPut) gate = new Promise((r) => (release = r));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(opts.team ?? ONE);
        if (url === "/api/recipes") return json(DISHES);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        await gate;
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
function chipTitles(r: HTMLElement) {
  return [...r.querySelectorAll('[data-kind="dish"]')].map((c) => c.firstElementChild?.textContent ?? c.textContent);
}
function addButton(cardName: string, meal: string) {
  return within(row(cardName, meal)).getByRole("button", { name: /: étel hozzáadása$/ });
}
async function openPicker(cardName: string, meal: string) {
  await userEvent.click(addButton(cardName, meal));
  return screen.getByRole("dialog");
}

const MARK_ONE = "Nem főzök ekkor (házon kívül, maradék…)";
const MARK_TWO = "Nem főzünk ekkor (házon kívül, maradék…)";
const UNMARK = "Mégis tervezek ide";

describe("PlanPage: marking a slot not cooking", () => {
  it("marks an empty slot from its picker, shows the label and keeps it after a reload", async () => {
    stubBackend();
    const first = renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Vacsora");
    expect(within(dlg).queryByRole("button", { name: UNMARK })).toBeNull();
    const mark = within(dlg).getByRole("button", { name: MARK_ONE });
    expect(mark).toHaveAttribute("data-not-cooking");
    await userEvent.click(mark);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await within(row(MA, "Vacsora")).findByText("Nem főzök")).toBeInTheDocument();
    expect(chipTitles(row(MA, "Vacsora"))).toEqual([]);
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: true, entries: [] } }]);
    // The row keeps its add button, so the slot can be changed again.
    expect(addButton(MA, "Vacsora")).toBeEnabled();

    first.unmount();
    renderPlan();
    await loaded();
    expect(await within(row(MA, "Vacsora")).findByText("Nem főzök")).toBeInTheDocument();
    expect(puts).toHaveLength(1);
  });

  it("words the action and the label for a team of two or more", async () => {
    stubBackend({ team: TWO });
    renderPlan();
    await loaded();
    const dlg = await openPicker(HOLNAP, "Ebéd");
    expect(within(dlg).queryByRole("button", { name: MARK_ONE })).toBeNull();
    await userEvent.click(within(dlg).getByRole("button", { name: MARK_TWO }));
    expect(await within(row(HOLNAP, "Ebéd")).findByText("Nem főzünk")).toBeInTheDocument();
    expect(screen.queryByText("Nem főzök")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-07/ebed", body: { not_cooking: true, entries: [] } }]);
  });

  it("marking a slot that holds dishes and leftovers replaces them", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1), leftover(2), place(6, { servings: 6 })])] });
    renderPlan();
    await loaded();
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Gulyásleves", "Rakott krumpli"]);
    const dlg = await openPicker(MA, "Ebéd");
    await userEvent.click(within(dlg).getByRole("button", { name: MARK_ONE }));
    expect(await within(row(MA, "Ebéd")).findByText("Nem főzök")).toBeInTheDocument();
    expect(chipTitles(row(MA, "Ebéd"))).toEqual([]);
    expect(row(MA, "Ebéd").querySelector('[data-kind="leftover"]')).toBeNull();
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/ebed", body: { not_cooking: true, entries: [] } }]);
  });

  it("disables the row's add button while the mark is saving", async () => {
    stubBackend({ holdPut: true });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Reggeli");
    await userEvent.click(within(dlg).getByRole("button", { name: MARK_ONE }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(addButton(MA, "Reggeli")).toBeDisabled());
    release();
    expect(await within(row(MA, "Reggeli")).findByText("Nem főzök")).toBeInTheDocument();
    await vi.waitFor(() => expect(addButton(MA, "Reggeli")).toBeEnabled());
  });

  it("shows the save error and leaves the slot as it was when the PUT fails", async () => {
    stubBackend({ putFails: true });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Vacsora");
    await userEvent.click(within(dlg).getByRole("button", { name: MARK_ONE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A változást nem sikerült menteni.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(row(MA, "Vacsora")).queryByText("Nem főzök")).toBeNull();
    expect(within(card(MA)).getByText("0/5")).toBeInTheDocument();
    expect(puts).toHaveLength(1);
  });
});

describe("PlanPage: unmarking a not-cooking slot", () => {
  it("offers Mégis tervezek ide instead of the mark, and it empties the slot for good", async () => {
    stubBackend({ slots: [slot(TODAY, "vacsora", [], true)] });
    const first = renderPlan();
    await loaded();
    expect(within(row(MA, "Vacsora")).getByText("Nem főzök")).toBeInTheDocument();
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();

    const dlg = await openPicker(MA, "Vacsora");
    expect(within(dlg).queryByRole("button", { name: MARK_ONE })).toBeNull();
    // The rest of the picker is there as usual.
    expect(within(dlg).getByRole("searchbox", { name: "Étel keresése" })).toBeInTheDocument();
    expect(within(dlg).getByRole("group", { name: "Összes étel" })).toBeInTheDocument();
    const unmark = within(dlg).getByRole("button", { name: UNMARK });
    expect(unmark).toHaveAttribute("data-cooking");
    await userEvent.click(unmark);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await within(card(MA)).findByText("0/5")).toBeInTheDocument();
    expect(within(row(MA, "Vacsora")).queryByText("Nem főzök")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: false, entries: [] } }]);

    first.unmount();
    renderPlan();
    await loaded();
    expect(within(card(MA)).getByText("0/5")).toBeInTheDocument();
    expect(within(row(MA, "Vacsora")).queryByText("Nem főzök")).toBeNull();
  });

  it("choosing a dish in a not-cooking slot replaces the mark with the dish", async () => {
    stubBackend({ slots: [slot(TODAY, "vacsora", [], true)], team: TWO });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Vacsora");
    const lecso = within(dlg).getByRole("group", { name: "Összes étel" }).querySelector('[data-result="2"]') as HTMLButtonElement;
    await userEvent.click(lecso);
    await vi.waitFor(() => expect(chipTitles(row(MA, "Vacsora"))).toEqual(["Lecsó"]));
    expect(within(row(MA, "Vacsora")).queryByText("Nem főzünk")).toBeNull();
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: false, entries: [place(2)] } }]);
  });
});
