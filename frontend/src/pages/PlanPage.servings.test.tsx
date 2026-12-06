// Spec: docs/milestones/01-meal-planner/13-servings-and-cook-per-placement.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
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
function chip(r: HTMLElement, title: string) {
  return within(r).getByText(title).closest('[data-kind="dish"]') as HTMLElement;
}
// The overrides shown on a chip ("" when none).
function note(r: HTMLElement, title: string) {
  return chip(r, title).querySelector("small")?.textContent ?? "";
}
async function openPanel(cardName: string, meal: string, title: string) {
  const r = row(cardName, meal);
  await within(r).findByText(title);
  await userEvent.click(chip(r, title));
  return screen.getByRole("dialog");
}
const servingsValue = (dlg: HTMLElement) => dlg.querySelector("[data-servings]")?.textContent;
const stepper = (dlg: HTMLElement) => within(dlg).getByRole("group", { name: "Adag" });
const fewer = (dlg: HTMLElement) => within(stepper(dlg)).getByRole("button", { name: "Kevesebb" });
const more = (dlg: HTMLElement) => within(stepper(dlg)).getByRole("button", { name: "Több" });
const DEFAULT_NOTE = "Az ételnél mentett alapértelmezett adag.";
const OVERRIDE_NOTE = "Csak erre az alkalomra. Az ételnél mentett adag: 4.";
const cooks = (dlg: HTMLElement) => within(dlg).getByRole("group", { name: "Ki főzi?" });
const pressed = (dlg: HTMLElement) =>
  within(cooks(dlg))
    .getAllByRole("button")
    .map((b) => `${b.textContent}:${b.getAttribute("aria-pressed")}`);

describe("PlanPage dish panel: servings", () => {
  it("shows the dish default with a stepper, no reset and, for one person, no cook choice", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(screen.getByRole("dialog", { name: MA_EBED })).toBe(dlg);
    expect(within(dlg).getByText("Adag")).toBeInTheDocument();
    expect(servingsValue(dlg)).toBe("4");
    expect(fewer(dlg)).toBeEnabled();
    expect(more(dlg)).toBeEnabled();
    expect(within(dlg).getByText(DEFAULT_NOTE)).toBeInTheDocument();
    expect(within(dlg).queryByRole("button", { name: "Visszaállítás" })).toBeNull();
    expect(within(dlg).queryByRole("group", { name: "Ki főzi?" })).toBeNull();
    expect(within(dlg).queryByText("Ki főzi?")).toBeNull();
    // Feature 9 parts stay.
    expect(within(dlg).getByRole("link", { name: "Étel szerkesztése" })).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Eltávolítás innen" })).toBeInTheDocument();
    expect(puts).toHaveLength(0);
  });

  it("Több saves an override for this occasion only, keeps the panel open, shows N adag on the chip and survives a reload", async () => {
    stubBackend({
      slots: [slot(TODAY, "ebed", [place(1), leftover(null)]), slot("2030-03-07", "vacsora", [place(1)])],
    });
    const first = renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    await userEvent.click(more(dlg));
    expect(puts).toEqual([
      { url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(1, { servings: 5 }), leftover(null)] } },
    ]);
    expect(screen.getByRole("dialog")).toBe(dlg);
    await vi.waitFor(() => expect(servingsValue(dlg)).toBe("5"));
    expect(within(dlg).getByText(OVERRIDE_NOTE, { exact: false })).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Visszaállítás" })).toBeInTheDocument();
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("5 adag");
    expect(chip(row(MA, "Ebéd"), "Gulyásleves").textContent).toBe("Gulyásleves5 adag");

    await vi.waitFor(() => expect(more(dlg)).toBeEnabled());
    await userEvent.click(more(dlg));
    expect(puts[1].body).toEqual({ not_cooking: false, entries: [place(1, { servings: 6 }), leftover(null)] });
    await vi.waitFor(() => expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("6 adag"));
    // The same dish on another day keeps its default.
    expect(note(row(HOLNAP, "Vacsora"), "Gulyásleves")).toBe("");

    first.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Gulyásleves");
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("6 adag");
    expect(note(row(HOLNAP, "Vacsora"), "Gulyásleves")).toBe("");
  });

  it("Visszaállítás removes the override, keeps the cook, and the chip loses N adag", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1), place(2, { servings: 6, cook: "p_anna" })])] });
    const first = renderPlan();
    await loaded();
    expect(await within(row(MA, "Ebéd")).findByText("6 adag · Anna")).toBeInTheDocument();
    const dlg = await openPanel(MA, "Ebéd", "Lecsó");
    expect(servingsValue(dlg)).toBe("6");
    expect(within(dlg).getByText(OVERRIDE_NOTE, { exact: false })).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Visszaállítás" }));
    expect(puts).toEqual([
      { url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(1), place(2, { cook: "p_anna" })] } },
    ]);
    await vi.waitFor(() => expect(servingsValue(dlg)).toBe("4"));
    expect(within(dlg).getByText(DEFAULT_NOTE)).toBeInTheDocument();
    expect(within(dlg).queryByRole("button", { name: "Visszaállítás" })).toBeNull();
    expect(note(row(MA, "Ebéd"), "Lecsó")).toBe("Anna");

    first.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Lecsó");
    expect(note(row(MA, "Ebéd"), "Lecsó")).toBe("Anna");
  });

  it("stepping back to the dish default stores null and clears the chip", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { servings: 5 })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    await userEvent.click(fewer(dlg));
    expect(puts[0].body).toEqual({ not_cooking: false, entries: [place(1)] });
    await vi.waitFor(() => expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe(""));
    expect(within(dlg).getByText(DEFAULT_NOTE)).toBeInTheDocument();
  });

  it("stops at 1 and at 99", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { servings: 1 }), place(2, { servings: 99 })])] });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(servingsValue(dlg)).toBe("1");
    expect(fewer(dlg)).toBeDisabled();
    expect(more(dlg)).toBeEnabled();
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
    dlg = await openPanel(MA, "Ebéd", "Lecsó");
    expect(servingsValue(dlg)).toBe("99");
    expect(more(dlg)).toBeDisabled();
    expect(fewer(dlg)).toBeEnabled();
    expect(puts).toHaveLength(0);
  });

  it("disables the controls while the slot is saving", async () => {
    stubBackend({ team: TWO, holdPut: true, slots: [slot(TODAY, "ebed", [place(1, { servings: 6 })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    await userEvent.click(more(dlg));
    expect(fewer(dlg)).toBeDisabled();
    expect(more(dlg)).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Visszaállítás" })).toBeDisabled();
    for (const b of within(cooks(dlg)).getAllByRole("button")) expect(b).toBeDisabled();
    await userEvent.click(more(dlg));
    expect(puts).toHaveLength(1);
    release();
    await vi.waitFor(() => expect(more(dlg)).toBeEnabled());
    expect(servingsValue(dlg)).toBe("7");
  });

  it("on a failed save shows the error and keeps the old value", async () => {
    stubBackend({ putFails: true, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    await userEvent.click(more(dlg));
    expect(await screen.findByRole("alert")).toHaveTextContent("A változást nem sikerült menteni.");
    expect(servingsValue(dlg)).toBe("4");
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("");
  });
});

describe("PlanPage dish panel: cook", () => {
  it("with two people offers a choice with the main user selected; a non-main cook shows on the chip and survives a reload", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1, { servings: 6 }), place(2)])] });
    const first = renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(within(dlg).getByText("Ki főzi?")).toBeInTheDocument();
    expect(pressed(dlg)).toEqual(["Én:true", "Anna:false"]);
    await userEvent.click(within(cooks(dlg)).getByRole("button", { name: "Anna" }));
    expect(puts).toEqual([
      { url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(1, { servings: 6, cook: "p_anna" }), place(2)] } },
    ]);
    expect(screen.getByRole("dialog")).toBe(dlg);
    await vi.waitFor(() => expect(pressed(dlg)).toEqual(["Én:false", "Anna:true"]));
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("6 adag · Anna");
    expect(note(row(MA, "Ebéd"), "Lecsó")).toBe("");

    first.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Gulyásleves");
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("6 adag · Anna");

    dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(pressed(dlg)).toEqual(["Én:false", "Anna:true"]);
    await userEvent.click(within(cooks(dlg)).getByRole("button", { name: "Én" }));
    expect(puts[1].body).toEqual({ not_cooking: false, entries: [place(1, { servings: 6 }), place(2)] });
    await vi.waitFor(() => expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("6 adag"));
  });

  it("clicking the selected cook saves nothing", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1, { cook: "p_anna" })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    await userEvent.click(within(cooks(dlg)).getByRole("button", { name: "Anna" }));
    expect(puts).toHaveLength(0);
  });

  it("treats a stored cook who is now the main user, or no longer in the team, as the main user", async () => {
    const ANNA_FIRST = [TWO[1], TWO[0]];
    stubBackend({
      team: ANNA_FIRST,
      slots: [slot(TODAY, "ebed", [place(1, { cook: "p_anna", servings: 4 }), place(2, { cook: "p_gone" })])],
    });
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Gulyásleves");
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("");
    expect(note(row(MA, "Ebéd"), "Lecsó")).toBe("");
    let dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(pressed(dlg)).toEqual(["Anna:true", "Én:false"]);
    expect(within(dlg).getByText(DEFAULT_NOTE)).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
    dlg = await openPanel(MA, "Ebéd", "Lecsó");
    expect(pressed(dlg)).toEqual(["Anna:true", "Én:false"]);
    await userEvent.click(within(cooks(dlg)).getByRole("button", { name: "Én" }));
    expect(puts[0].body).toEqual({ not_cooking: false, entries: [place(1, { cook: "p_anna", servings: 4 }), place(2, { cook: "me" })] });
    await vi.waitFor(() => expect(note(row(MA, "Ebéd"), "Lecsó")).toBe("Én"));
  });

  it("has touch-sized controls", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Gulyásleves");
    for (const b of [fewer(dlg), more(dlg)]) expect(b).toHaveClass("h-10", "w-10");
    for (const b of within(cooks(dlg)).getAllByRole("button")) {
      expect(b).toHaveAttribute("data-cook");
      expect(b).toHaveClass("min-h-10");
    }
  });
});
