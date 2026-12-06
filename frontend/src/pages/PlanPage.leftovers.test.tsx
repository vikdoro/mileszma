// Spec: docs/milestones/01-meal-planner/12-leftovers.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";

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

const OPEN_ONE = "Maradékot eszem";
const OPEN_TWO = "Maradékot eszünk";
const NONE = "Maradék, étel nélkül";

function leftoverChips(r: HTMLElement) {
  return [...r.querySelectorAll('[data-kind="leftover"]')].map((c) => c.textContent);
}
async function openLeftovers(cardName: string, meal: string, name = OPEN_ONE) {
  const dlg = await openPicker(cardName, meal);
  await userEvent.click(within(dlg).getByRole("button", { name }));
  return dlg;
}
const recentGroup = (dlg: HTMLElement) => within(dlg).queryByRole("group", { name: "Az elmúlt 7 nap" });
const otherGroup = (dlg: HTMLElement) => within(dlg).queryByRole("group", { name: "Minden más" });
const ids = (g: HTMLElement | null) => (g ? [...g.querySelectorAll("[data-leftover]")].map((b) => Number(b.getAttribute("data-leftover"))) : []);
const leftoverButton = (dlg: HTMLElement, id: number) => dlg.querySelector(`[data-leftover="${id}"]`) as HTMLButtonElement;

// History around today (2030-03-06), target Ma · Vacsora. Previous 7 days = 02-27 … 03-05, plus Ma's earlier meals.
const HISTORY = [
  slot("2030-03-03", "vacsora", [place(1)]),
  slot("2030-02-27", "ebed", [place(5)]), // 7 days before: in
  slot("2030-02-26", "vacsora", [place(4)]), // 8 days before: only by search
  slot("2030-03-05", "reggeli", [place(1)]),
  slot("2030-03-05", "ebed", [place(2)]),
  slot("2030-03-04", "ebed", [leftover(7)]), // a leftovers entry is not a planned dish
  slot(TODAY, "ebed", [place(6)]), // earlier the same day
  slot("2030-03-07", "reggeli", [place(3)]), // future: out
];

describe("PlanPage leftovers: opening", () => {
  it("opens a leftovers view from the picker foot and goes back", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Vacsora");
    const open = within(dlg).getByRole("button", { name: OPEN_ONE });
    expect(open).toHaveAttribute("data-leftovers");
    // Both foot actions are there.
    expect(within(dlg).getByRole("button", { name: "Nem főzök ekkor (házon kívül, maradék…)" })).toBeInTheDocument();
    await userEvent.click(open);

    expect(screen.getByRole("dialog")).toBe(dlg);
    expect(within(dlg).getByRole("heading", { name: "Maradék" })).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: NONE })).toHaveAttribute("data-leftover-none");
    expect(within(dlg).getByRole("searchbox", { name: "Maradék keresése" })).toBeInTheDocument();
    expect(within(dlg).queryByRole("group", { name: "Javaslatok" })).toBeNull();
    expect(within(dlg).queryByRole("group", { name: "Összes étel" })).toBeNull();
    expect(within(dlg).queryByRole("searchbox", { name: "Étel keresése" })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: OPEN_ONE })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: /^Nem főzök ekkor/ })).toBeNull();

    await userEvent.click(within(dlg).getByRole("button", { name: "Vissza" }));
    expect(within(dlg).getByRole("searchbox", { name: "Étel keresése" })).toBeInTheDocument();
    expect(within(dlg).getByRole("group", { name: "Összes étel" })).toBeInTheDocument();
    expect(within(dlg).queryByRole("heading", { name: "Maradék" })).toBeNull();
    expect(puts).toHaveLength(0);
  });

  it("words the foot action for a team of two or more", async () => {
    stubBackend({ team: TWO });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    expect(within(dlg).queryByRole("button", { name: OPEN_ONE })).toBeNull();
    await userEvent.click(within(dlg).getByRole("button", { name: OPEN_TWO }));
    expect(within(dlg).getByRole("button", { name: NONE })).toBeInTheDocument();
  });
});

describe("PlanPage leftovers: adding", () => {
  it("adds a leftovers entry without a dish, and it survives a reload", async () => {
    stubBackend();
    const first = renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    await userEvent.click(within(dlg).getByRole("button", { name: NONE }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: false, entries: [leftover(null)] } }]);
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Vacsora"))).toEqual(["Maradék"]));
    expect(chipTitles(row(MA, "Vacsora"))).toEqual([]);
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();

    first.unmount();
    renderPlan();
    await loaded();
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Vacsora"))).toEqual(["Maradék"]));
    expect(puts).toHaveLength(1);
  });

  it("lists dishes from the previous 7 days first, most recent first, and adds the chosen one for good", async () => {
    stubBackend({ slots: HISTORY });
    const first = renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    await vi.waitFor(() => expect(ids(recentGroup(dlg))).toEqual([6, 2, 1, 5]));
    const recent = recentGroup(dlg)!;
    expect([...recent.querySelectorAll("[data-leftover]")].map((b) => b.textContent)).toEqual([
      "Rakott krumpliaznap",
      "Lecsóelőző nap",
      "Gulyásleveselőző nap",
      "Palacsinta7 napja",
    ]);
    // Without a query, nothing else is listed.
    expect(otherGroup(dlg)).toBeNull();

    await userEvent.click(leftoverButton(dlg, 2));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: false, entries: [leftover(2)] } }]);
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Vacsora"))).toEqual(["Maradék: Lecsó"]));
    expect(chipTitles(row(MA, "Vacsora"))).toEqual([]);

    first.unmount();
    renderPlan();
    await loaded();
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Vacsora"))).toEqual(["Maradék: Lecsó"]));
  });

  it("search keeps matching recent dishes first and finds any other dish; Enter takes the first", async () => {
    stubBackend({ slots: HISTORY });
    renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    await vi.waitFor(() => expect(ids(recentGroup(dlg))).toHaveLength(4));
    const search = within(dlg).getByRole("searchbox", { name: "Maradék keresése" });

    await userEvent.type(search, "a");
    expect(ids(recentGroup(dlg))).toEqual([6, 1, 5]); // Rakott krumpli, Gulyásleves, Palacsinta
    expect(ids(otherGroup(dlg))).toEqual([7]); // Tükörtojás

    await userEvent.clear(search);
    await userEvent.type(search, "PÖRK");
    expect(recentGroup(dlg)).toBeNull();
    expect(ids(otherGroup(dlg))).toEqual([4]);

    await userEvent.clear(search);
    await userEvent.type(search, "zzz");
    expect(recentGroup(dlg)).toBeNull();
    expect(otherGroup(dlg)).toBeNull();
    expect(within(dlg).getByText("Nincs ilyen mentett étel.")).toBeInTheDocument();
    expect(dlg.querySelector("[data-new-dish]")).toBeNull();

    await userEvent.clear(search);
    await userEvent.type(search, "pörk");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: false, entries: [leftover(4)] } }]);
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Vacsora"))).toEqual(["Maradék: Pörkölt"]));
  });

  it("says so when nothing was planned in the previous 7 days, and search still finds every dish", async () => {
    stubBackend({ slots: [slot("2030-02-20", "ebed", [place(2)])] });
    renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    expect(await within(dlg).findByText("Az elmúlt 7 napban nem volt tervezett étel.")).toBeInTheDocument();
    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Maradék keresése" }), "lecs");
    expect(ids(otherGroup(dlg))).toEqual([2]);
  });

  it("adds a leftovers entry next to a fresh dish, and both survive a reload", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { servings: 6 })])] });
    const first = renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Ebéd");
    await userEvent.click(within(dlg).getByRole("button", { name: NONE }));
    expect(puts).toEqual([
      { url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(1, { servings: 6 }), leftover(null)] } },
    ]);
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Ebéd"))).toEqual(["Maradék"]));
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Gulyásleves"]);
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();

    first.unmount();
    renderPlan();
    await loaded();
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Ebéd"))).toEqual(["Maradék"]));
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Gulyásleves"]);
  });

  it("disables leftovers entries the slot already holds", async () => {
    stubBackend({ slots: [...HISTORY, slot(TODAY, "vacsora", [leftover(null), leftover(2), place(6)])] });
    renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    await vi.waitFor(() => expect(ids(recentGroup(dlg))).toEqual([6, 2, 1, 5]));
    expect(within(dlg).getByRole("button", { name: NONE })).toBeDisabled();
    expect(leftoverButton(dlg, 2)).toBeDisabled();
    expect(leftoverButton(dlg, 2).textContent).toContain("✓");
    // A placement of a dish does not block its leftovers.
    expect(leftoverButton(dlg, 6)).toBeEnabled();
    expect(leftoverButton(dlg, 1)).toBeEnabled();
  });

  it("adding leftovers to a not-cooking slot replaces the mark", async () => {
    stubBackend({ slots: [slot(TODAY, "vacsora", [], true)] });
    renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    await userEvent.click(within(dlg).getByRole("button", { name: NONE }));
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/vacsora", body: { not_cooking: false, entries: [leftover(null)] } }]);
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Vacsora"))).toEqual(["Maradék"]));
    expect(within(row(MA, "Vacsora")).queryByText("Nem főzök")).toBeNull();
  });

  it("shows the save error and adds nothing when the PUT fails", async () => {
    stubBackend({ putFails: true });
    renderPlan();
    await loaded();
    const dlg = await openLeftovers(MA, "Vacsora");
    await userEvent.click(within(dlg).getByRole("button", { name: NONE }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A változást nem sikerült menteni.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(leftoverChips(row(MA, "Vacsora"))).toEqual([]);
    expect(within(card(MA)).getByText("0/5")).toBeInTheDocument();
  });
});

describe("PlanPage leftovers: removing", () => {
  it("a leftovers chip opens a panel that removes just that entry, for good", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1), leftover(2), leftover(null)])] });
    const first = renderPlan();
    await loaded();
    const chip = (await within(row(MA, "Ebéd")).findByText("Maradék: Lecsó")).closest("[data-kind]") as HTMLElement;
    expect(chip.tagName).toBe("BUTTON");
    await userEvent.click(chip);
    const dlg = screen.getByRole("dialog", { name: "szerda, márc. 6. · Ebéd" });
    expect(within(dlg).getByRole("heading", { name: "Maradék: Lecsó" })).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Eltávolítás innen" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(1), leftover(null)] } }]);
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Ebéd"))).toEqual(["Maradék"]));
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Gulyásleves"]);

    first.unmount();
    renderPlan();
    await loaded();
    await vi.waitFor(() => expect(leftoverChips(row(MA, "Ebéd"))).toEqual(["Maradék"]));
  });

  it("removing the only leftovers entry without a dish empties the row", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [leftover(null)])] });
    renderPlan();
    await loaded();
    expect(await within(card(MA)).findByText("1/5")).toBeInTheDocument();
    await userEvent.click(within(row(MA, "Ebéd")).getByText("Maradék"));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByRole("heading", { name: "Maradék" })).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Eltávolítás innen" }));
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [] } }]);
    expect(await within(card(MA)).findByText("0/5")).toBeInTheDocument();
    expect(leftoverChips(row(MA, "Ebéd"))).toEqual([]);
  });
});
