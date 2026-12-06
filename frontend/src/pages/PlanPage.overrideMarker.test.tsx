// Spec: docs/milestones/02-dishes-and-ingredients/11-override-indicator-and-reset.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const HOLNAP = "Holnap · csütörtök, márc. 7.";

const MARKER = "módosított hozzávalók"; // chip marker text
const STATUS = "Módosított hozzávalók ennél az alkalomnál."; // panel note, non-empty override
const STATUS_EMPTY = "Módosított hozzávalók ennél az alkalomnál: nincs hozzávaló."; // panel note, [] override
const RESET = "Eredeti hozzávalók visszaállítása";
const CONFIRM = "Biztosan visszaállítod? A módosított lista elvész.";
const YES = "Igen, visszaállítom";
const EDITOR = "Hozzávalók ennél az alkalomnál";
const SAVE = "Mentés ennél az alkalomnál";
const SAVE_ERROR = "A változást nem sikerült menteni.";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "ebed", name: "Ebéd" },
  { id: "vacsora", name: "Vacsora" },
];
const ONE = [{ id: "me", name: "Én" }];
const TWO = [
  { id: "me", name: "Én" },
  { id: "p_anna", name: "Anna" },
];

const MIZO = {
  product_id: 12345,
  name: "Mizo tejföl 20%",
  price: 389,
  image_url: null,
  description: null,
  textual_amount: null,
  pack: { amount: 330, unit: "g" },
  in_stock: true,
};
const CHICKEN = { name: "Csirkemell", amount: 60, unit: "dkg", source: "home", kifli_product: null };
const SOUR_CREAM = { name: "Tejföl", amount: 2, unit: "dl", source: "kifli", kifli_product: MIZO };
const ONION = { name: "Vöröshagyma", amount: 1, unit: "pcs", source: "home", kifli_product: null };
const OV = [{ ...CHICKEN, amount: 40 }, SOUR_CREAM]; // an override: amount changed, onion left out

interface Recipe {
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
const recipe = (id: number, title: string, ingredients: unknown[]): Recipe => ({
  id,
  title,
  servings: 4,
  steps: [],
  notes: "",
  ingredients,
  meals: [],
  side: "none",
  updated_at: "2030-01-01T00:00:00Z",
});
const summary = (r: Recipe) => ({
  id: r.id,
  title: r.title,
  servings: r.servings,
  ingredient_count: r.ingredients.length,
  updated_at: r.updated_at,
  meals: r.meals,
  side: r.side,
});

interface Entry {
  leftover: boolean;
  dish: number | null;
  servings: number | null;
  cook: string | null;
  ingredients?: unknown[] | null;
}
interface Slot {
  date: string;
  meal: string;
  not_cooking: boolean;
  entries: Entry[];
}
const place = (dish: number, over: Partial<Entry> = {}): Entry => ({ leftover: false, dish, servings: null, cook: null, ...over });
const leftover = (dish: number | null): Entry => ({ leftover: true, dish, servings: null, cook: null });
const slot = (date: string, meal: string, entries: Entry[]): Slot => ({ date, meal, not_cooking: false, entries });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// An in-memory backend. PUT /api/plan/... replaces a slot and answers with it, the way the real API does:
// an entry without `ingredients` (or with null) comes back with `ingredients: null`, leftovers always null.
// PUT /api/recipes/:id replaces a dish (the plan is not touched: overrides are frozen copies).
// `holdPut` keeps every plan PUT pending until `release()`.
let store: Map<string, Slot>;
let recipes: Map<number, Recipe>;
let puts: { url: string; body: { not_cooking: boolean; entries: Entry[] } }[];
let calls: { method: string; url: string }[];
let release: () => void;

function stubBackend(opts: { slots?: Slot[]; team?: typeof ONE; holdPut?: boolean; putStatus?: number } = {}) {
  store = new Map((opts.slots ?? []).map((s) => [`${s.date}|${s.meal}`, s]));
  recipes = new Map([
    [1, recipe(1, "Paprikás csirke", [CHICKEN, SOUR_CREAM, ONION])],
    [2, recipe(2, "Lecsó", [])],
    [3, recipe(3, "Rizs", [])],
  ]);
  puts = [];
  calls = [];
  let gate: Promise<void> = Promise.resolve();
  release = () => {};
  if (opts.holdPut) gate = new Promise((r) => (release = r));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      const r = url.match(/^\/api\/recipes\/(\d+)$/);
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(opts.team ?? ONE);
        if (url === "/api/recipes") return json([...recipes.values()].map(summary));
        if (r) return json(recipes.get(Number(r[1])));
        if (url === "/api/kifli/status") return json({ connected: true });
        if (url === `/api/kifli/products/${MIZO.product_id}`) return json(MIZO);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      if (method === "PUT" && r) {
        const body = JSON.parse(String(init?.body));
        const id = Number(r[1]);
        const next = { ...recipes.get(id)!, ...body, id, updated_at: "2030-01-02T00:00:00Z" };
        recipes.set(id, next);
        return json(next);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        await gate;
        if (opts.putStatus) return json({ detail: "boom" }, opts.putStatus);
        const entries = (body.entries as Entry[]).map((e) => ({ ...e, ingredients: e.leftover ? null : (e.ingredients ?? null) }));
        const saved: Slot = { date: p[1], meal: p[2], not_cooking: body.not_cooking, entries };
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
  await within(await screen.findByTestId("plan-days")).findAllByRole("region");
}
function card(name: string) {
  return within(screen.getByTestId("plan-days")).getByRole("region", { name });
}
function row(cardName: string, meal: string) {
  return within(card(cardName)).getByRole("group", { name: meal });
}
function chip(r: HTMLElement, title: string) {
  return within(r).getByText(title).closest('[data-kind="dish"]') as HTMLElement;
}
const marker = (c: HTMLElement) => c.querySelector("[data-override]");
async function openPanel(cardName: string, meal: string, title: string) {
  const r = row(cardName, meal);
  await within(r).findByText(title);
  await userEvent.click(chip(r, title));
  return screen.getByRole("dialog");
}
async function openEditor(dlg: HTMLElement) {
  await userEvent.click(within(dlg).getByRole("button", { name: EDITOR }));
  const ed = within(dlg).getByRole("region", { name: EDITOR });
  await vi.waitFor(() => expect(within(ed).queryByText("Betöltés…")).toBeNull());
  return ed;
}
const editorOf = (dlg: HTMLElement) => within(dlg).queryByRole("region", { name: EDITOR });
const editorClosed = (dlg: HTMLElement) => vi.waitFor(() => expect(editorOf(dlg)).toBeNull());
const names = (ed: HTMLElement) =>
  within(ed)
    .queryAllByRole("textbox", { name: /^Hozzávaló neve/ })
    .map((i) => (i as HTMLInputElement).value);
const amount = (scope: HTMLElement, label: string) => within(scope).getByRole("textbox", { name: `Mennyiség: ${label}` }) as HTMLInputElement;
const save = (ed: HTMLElement) => userEvent.click(within(ed).getByRole("button", { name: SAVE }));
const recipeGets = (id: number) => calls.filter((c) => c.method === "GET" && c.url === `/api/recipes/${id}`).length;
const planPuts = () => calls.filter((c) => c.method === "PUT" && c.url.startsWith("/api/plan/"));
const servingsValue = (dlg: HTMLElement) => dlg.querySelector("[data-servings]")?.textContent;
const more = (dlg: HTMLElement) => within(within(dlg).getByRole("group", { name: "Adag" })).getByRole("button", { name: "Több" });
// Starts the reset and confirms it.
async function resetAndConfirm(dlg: HTMLElement) {
  await userEvent.click(within(dlg).getByRole("button", { name: RESET }));
  await userEvent.click(within(dlg).getByRole("button", { name: YES }));
}

describe("PlanPage: override marker on the chip", () => {
  it("marks a placement with an override, an empty one included; a placement without one, or a leftovers entry, shows nothing", async () => {
    stubBackend({
      slots: [
        slot(TODAY, "ebed", [place(1, { ingredients: OV }), place(2, { ingredients: [] }), leftover(3)]),
        slot("2030-03-07", "vacsora", [place(1), place(2, { ingredients: null })]),
      ],
    });
    renderPlan();
    await loaded();
    const ebed = row(MA, "Ebéd");
    await within(ebed).findByText("Paprikás csirke");
    for (const title of ["Paprikás csirke", "Lecsó"]) {
      const c = chip(ebed, title);
      expect(marker(c)).not.toBeNull();
      expect(marker(c)!.textContent).toBe(MARKER);
      expect(c).toHaveAccessibleName(new RegExp(`^${title}.*${MARKER}$`));
      expect(c.firstElementChild!.textContent).toBe(title); // the title stays the chip's first child
      expect(c.querySelector("small")).toBeNull(); // no servings/cook note: the marker is not a <small>
    }
    expect(ebed.querySelector('[data-kind="leftover"]')!.querySelector("[data-override]")).toBeNull();

    const vacsora = row(HOLNAP, "Vacsora");
    for (const title of ["Paprikás csirke", "Lecsó"]) {
      const c = chip(vacsora, title);
      expect(marker(c)).toBeNull();
      expect(c.textContent).toBe(title);
    }
  });

  it("shows the marker after the servings and cook note, and the chip can wrap without the note or marker breaking", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1, { servings: 6, cook: "p_anna", ingredients: OV })])] });
    renderPlan();
    await loaded();
    const c = chip(row(MA, "Ebéd"), "Paprikás csirke");
    await vi.waitFor(() => expect(marker(c)).not.toBeNull());
    expect(c.querySelector("small")!.textContent).toBe("6 adag · Anna"); // feature 13's note, unchanged
    expect(c.lastElementChild).toBe(marker(c));
    expect([...c.children].map((e) => e.textContent)).toEqual(["Paprikás csirke", "6 adag · Anna", MARKER]);
    expect(c).toHaveClass("flex-wrap");
    expect(c).not.toHaveClass("rounded-full");
    expect(c).toHaveClass("rounded-2xl");
    expect(marker(c)).toHaveClass("whitespace-nowrap");
    expect(c).toHaveAccessibleName(/^Paprikás csirke.*6 adag · Anna.*módosított hozzávalók$/);
  });
});

describe("PlanPage: override status in the dish panel", () => {
  it("says the list differs, with a reset control, only for a placement with an override", async () => {
    stubBackend({
      slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV }), place(2, { ingredients: [] })]), slot("2030-03-07", "vacsora", [place(1)])],
    });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(within(dlg).queryByText(STATUS_EMPTY)).toBeNull();
    const reset = within(dlg).getByRole("button", { name: RESET });
    expect(reset).toHaveClass("min-h-10");
    expect(reset).toBeEnabled();
    expect(within(dlg).getByRole("button", { name: EDITOR })).toBeInTheDocument(); // same button label as without an override
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    dlg = await openPanel(MA, "Ebéd", "Lecsó");
    expect(within(dlg).getByText(STATUS_EMPTY)).toBeInTheDocument();
    expect(within(dlg).queryByText(STATUS)).toBeNull();
    expect(within(dlg).getByRole("button", { name: RESET })).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    dlg = await openPanel(HOLNAP, "Vacsora", "Paprikás csirke");
    expect(within(dlg).queryByText(/Módosított hozzávalók/)).toBeNull();
    expect(within(dlg).queryByRole("button", { name: RESET })).toBeNull();
    expect(puts).toHaveLength(0);
  });

  it("the reset is not offered inside the override editor", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    expect(within(dlg).queryByRole("button", { name: RESET })).toBeNull();
    expect(within(dlg).queryByText(STATUS)).toBeNull();
    await userEvent.click(within(ed).getByRole("button", { name: "Mégse" }));
    expect(within(dlg).getByRole("button", { name: RESET })).toBeInTheDocument();
  });
});

describe("PlanPage: resetting to the dish's ingredients", () => {
  it("asks first; Mégse sends nothing", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(dlg).getByRole("button", { name: RESET }));
    expect(within(dlg).getByText(CONFIRM)).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: YES })).toHaveClass("min-h-10");
    const cancel = within(dlg).getAllByRole("button", { name: "Mégse" });
    expect(cancel).toHaveLength(1);
    expect(cancel[0]).toHaveClass("min-h-10");
    expect(within(dlg).queryByRole("button", { name: RESET })).toBeNull(); // the confirmation replaces the button
    expect(puts).toHaveLength(0);
    await userEvent.click(cancel[0]);
    expect(within(dlg).queryByText(CONFIRM)).toBeNull();
    expect(within(dlg).getByRole("button", { name: RESET })).toBeInTheDocument();
    expect(puts).toHaveLength(0);
  });

  it("removes the override (servings, cook and the other entries kept), the marker and the note; survives a reload", async () => {
    stubBackend({
      team: TWO,
      slots: [
        slot(TODAY, "ebed", [place(1, { servings: 6, cook: "p_anna", ingredients: OV }), place(2, { ingredients: [] }), leftover(3)]),
        slot("2030-03-07", "vacsora", [place(1, { ingredients: OV })]),
      ],
    });
    const first = renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await resetAndConfirm(dlg);
    expect(puts).toEqual([
      {
        url: "/api/plan/2030-03-06/ebed",
        body: {
          not_cooking: false,
          entries: [place(1, { servings: 6, cook: "p_anna", ingredients: null }), place(2, { ingredients: [] }), leftover(3)],
        },
      },
    ]);
    await vi.waitFor(() => expect(within(dlg).queryByText(STATUS)).toBeNull());
    expect(screen.getByRole("dialog")).toBe(dlg); // the panel stays open
    expect(within(dlg).queryByRole("button", { name: RESET })).toBeNull();
    expect(within(dlg).queryByText(CONFIRM)).toBeNull();
    expect(servingsValue(dlg)).toBe("6");
    const c = chip(row(MA, "Ebéd"), "Paprikás csirke");
    expect(marker(c)).toBeNull();
    expect(c.querySelector("small")!.textContent).toBe("6 adag · Anna");
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).not.toBeNull(); // the other placement's override is untouched
    expect(marker(chip(row(HOLNAP, "Vacsora"), "Paprikás csirke"))).not.toBeNull(); // so is the same dish on another day

    // The editor now starts from the dish again.
    const gets = recipeGets(1);
    const ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(recipeGets(1)).toBe(gets + 1);
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    first.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).not.toBeNull();
    expect(store.get(`${TODAY}|ebed`)!.entries[0]).toEqual(place(1, { servings: 6, cook: "p_anna", ingredients: null }));
    expect(calls.filter((x) => x.method !== "GET" && x.url.startsWith("/api/recipes"))).toEqual([]);
  });

  it("an empty override is reset the same way", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(2, { ingredients: [] })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Lecsó");
    await resetAndConfirm(dlg);
    expect(puts[0].body).toEqual({ not_cooking: false, entries: [place(2, { ingredients: null })] });
    await vi.waitFor(() => expect(within(dlg).queryByText(STATUS_EMPTY)).toBeNull());
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).toBeNull();
  });

  it("while the reset saves, the panel controls and the chip are disabled; a closed sheet still gets the result", async () => {
    stubBackend({ holdPut: true, slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await resetAndConfirm(dlg);
    expect(within(dlg).queryByText(CONFIRM)).toBeNull(); // confirming closes the question at once
    expect(within(dlg).getByRole("button", { name: RESET })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: EDITOR })).toBeDisabled();
    expect(more(dlg)).toBeDisabled();
    await userEvent.click(within(dlg).getByRole("button", { name: RESET }));
    expect(within(dlg).queryByText(CONFIRM)).toBeNull();
    expect(puts).toHaveLength(1);

    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
    expect(chip(row(MA, "Ebéd"), "Paprikás csirke")).toBeDisabled();
    await act(async () => {
      release();
    });
    await vi.waitFor(() => expect(chip(row(MA, "Ebéd"), "Paprikás csirke")).toBeEnabled());
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the reset control is disabled while another change to the slot is saving", async () => {
    stubBackend({ holdPut: true, slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(dlg).getByRole("button", { name: RESET }));
    await userEvent.click(more(dlg));
    expect(within(dlg).getByRole("button", { name: YES })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Mégse" })).toBeEnabled();
    await userEvent.click(within(dlg).getByRole("button", { name: "Mégse" }));
    expect(within(dlg).getByRole("button", { name: RESET })).toBeDisabled();
    await act(async () => {
      release();
    });
    await vi.waitFor(() => expect(within(dlg).getByRole("button", { name: RESET })).toBeEnabled());
    expect(puts).toHaveLength(1);
    expect(puts[0].body.entries).toEqual([place(1, { servings: 5, ingredients: OV })]); // the servings save kept the override
  });

  it("a failed reset shows the page alert and keeps the override, the marker and the note", async () => {
    stubBackend({ putStatus: 500, slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await resetAndConfirm(dlg);
    expect(await screen.findByText(SAVE_ERROR)).toBeInTheDocument();
    await vi.waitFor(() => expect(within(dlg).getByRole("button", { name: RESET })).toBeEnabled());
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
    expect(store.get(`${TODAY}|ebed`)!.entries).toEqual([place(1, { ingredients: OV })]);
  });
});

describe("PlanPage: saving the override editor without a change", () => {
  it("from the dish's list: sends nothing, closes the editor and leaves no override", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1), place(2)])] });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    let ed = await openEditor(dlg);
    await save(ed);
    await editorClosed(dlg);
    expect(screen.getByRole("dialog")).toBe(dlg);
    expect(within(dlg).queryByText(STATUS)).toBeNull();

    // Changes that normalise to the same list count as no change: "60,0" is 60, a padded name is trimmed.
    ed = await openEditor(dlg);
    await userEvent.clear(amount(ed, "Csirkemell"));
    await userEvent.type(amount(ed, "Csirkemell"), "60,0");
    await userEvent.type(within(ed).getByRole("textbox", { name: "Hozzávaló neve (3.)" }), "  ");
    await save(ed);
    await editorClosed(dlg);

    // A change undone before saving is no change either.
    ed = await openEditor(dlg);
    await userEvent.clear(amount(ed, "Csirkemell"));
    await userEvent.type(amount(ed, "Csirkemell"), "45");
    await userEvent.clear(amount(ed, "Csirkemell"));
    await userEvent.type(amount(ed, "Csirkemell"), "60");
    await save(ed);
    await editorClosed(dlg);
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    // A dish without ingredients, saved still empty.
    dlg = await openPanel(MA, "Ebéd", "Lecsó");
    ed = await openEditor(dlg);
    await save(ed);
    await editorClosed(dlg);

    expect(planPuts()).toEqual([]);
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).toBeNull();
  });

  it("from an existing override: sends nothing and the override stays", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV }), place(2, { ingredients: [] })])] });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    let ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl"]);
    await save(ed);
    await editorClosed(dlg);
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    dlg = await openPanel(MA, "Ebéd", "Lecsó");
    ed = await openEditor(dlg);
    await save(ed);
    await editorClosed(dlg);
    expect(within(dlg).getByText(STATUS_EMPTY)).toBeInTheDocument();

    expect(planPuts()).toEqual([]);
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).not.toBeNull();
  });

  it("a real change is saved and the marker and note appear", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).queryByText(STATUS)).toBeNull();
    const ed = await openEditor(dlg);
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Vöröshagyma" }));
    await save(ed);
    expect(puts[0].body.entries).toEqual([place(1, { ingredients: [CHICKEN, SOUR_CREAM] })]);
    await editorClosed(dlg);
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
  });
});

describe("Editing a dish keeps an existing override", () => {
  it("after the dish's list changes in the dish editor, the overridden placement keeps its list and marker; the plain one follows the dish", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV })]), slot("2030-03-07", "vacsora", [place(1)])] });
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<PlanPage today={TODAY} />} />
          <Route path="/etelek/:id" element={<DishEditPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(dlg).getByRole("link", { name: "Étel szerkesztése" }));
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    const amountField = await screen.findByRole("textbox", { name: "Mennyiség: Csirkemell" });
    await userEvent.clear(amountField);
    await userEvent.type(amountField, "80");
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await loaded();

    expect(recipes.get(1)!.ingredients[0]).toEqual({ ...CHICKEN, amount: 80 });
    expect(planPuts()).toEqual([]); // the dish save does not touch the plan
    expect(store.get(`${TODAY}|ebed`)!.entries).toEqual([place(1, { ingredients: OV })]);
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
    expect(marker(chip(row(HOLNAP, "Vacsora"), "Paprikás csirke"))).toBeNull();

    dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    let ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl"]);
    expect(amount(ed, "Csirkemell").value).toBe("40");
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    dlg = await openPanel(HOLNAP, "Vacsora", "Paprikás csirke");
    ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(amount(ed, "Csirkemell").value).toBe("80");
    expect(planPuts()).toEqual([]);
  });
});
