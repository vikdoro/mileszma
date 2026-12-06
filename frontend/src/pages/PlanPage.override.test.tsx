// Spec: docs/milestones/02-dishes-and-ingredients/10-ingredient-override-for-one-occasion.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const HOLNAP = "Holnap · csütörtök, márc. 7.";

const EDITOR = "Hozzávalók ennél az alkalomnál"; // panel button, editor heading and region name
const SAVE = "Mentés ennél az alkalomnál";
const EMPTY = "Nincs hozzávaló.";
const LOAD_FAILED = "A hozzávalókat nem sikerült betölteni.";
const PROMPT = "A Kifli nincs csatlakoztatva.";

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

const SOUR_CREAM_OUT = {
  product_id: 12345,
  name: "Mizo tejföl 20%",
  price: 389,
  image_url: null,
  description: null,
  textual_amount: null,
  pack: { amount: 330, unit: "g" },
  in_stock: false,
};
const TOLLE_FOUND = {
  product_id: 75111,
  name: "Tolle tejföl 20%",
  price: 459,
  image_url: "https://img.example/75111.jpg",
  description: null,
  textual_amount: "330 g",
  pack: { amount: 330, unit: "g" },
  in_stock: true,
};
const TOLLE_DETAILS = { ...TOLLE_FOUND, image_url: null, description: "Sűrű" };
const TOLLE_LINKED = { ...TOLLE_DETAILS, image_url: "https://img.example/75111.jpg" };

const CHICKEN = { name: "Csirkemell", amount: 60, unit: "dkg", source: "home", kifli_product: null };
const SOUR_CREAM = { name: "Tejföl", amount: 2, unit: "dl", source: "kifli", kifli_product: SOUR_CREAM_OUT };
const ONION = { name: "Vöröshagyma", amount: 1, unit: "pcs", source: "home", kifli_product: null };
const SALT = { name: "Só", amount: null, unit: null, source: "home", kifli_product: null };

function summary(id: number, title: string, ingredient_count: number) {
  return { id, title, servings: 4, ingredient_count, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none" };
}
function recipe(id: number, title: string, ingredients: unknown[]) {
  return { id, title, servings: 4, steps: [], notes: "", ingredients, meals: [], side: "none", updated_at: "2030-01-01T00:00:00Z" };
}
const RECIPES = {
  1: recipe(1, "Paprikás csirke", [CHICKEN, SOUR_CREAM, ONION]),
  2: recipe(2, "Lecsó", []),
  3: recipe(3, "Rizs", []),
} as Record<number, ReturnType<typeof recipe>>;
const DISHES = [summary(1, "Paprikás csirke", 3), summary(2, "Lecsó", 0), summary(3, "Rizs", 0)];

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
const slot = (date: string, meal: string, entries: Entry[], not_cooking = false): Slot => ({ date, meal, not_cooking, entries });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// An in-memory backend: PUT replaces a slot (echoing the body, as the real API stores an override as given),
// GET /api/plan reads a range, GET /api/recipes/:id reads a dish. `holdPut` keeps every PUT pending until `release()`.
let store: Map<string, Slot>;
let puts: { url: string; body: { not_cooking: boolean; entries: Entry[] } }[];
let calls: { method: string; url: string }[];
let release: () => void;

function stubBackend(
  opts: { slots?: Slot[]; team?: typeof ONE; holdPut?: boolean; putStatus?: number; recipeFails?: boolean; connected?: boolean } = {},
) {
  store = new Map((opts.slots ?? []).map((s) => [`${s.date}|${s.meal}`, s]));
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
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(opts.team ?? ONE);
        if (url === "/api/recipes") return json(DISHES);
        const r = url.match(/^\/api\/recipes\/(\d+)$/);
        if (r) return opts.recipeFails ? json({ detail: "boom" }, 500) : json(RECIPES[Number(r[1])]);
        if (url === "/api/kifli/status") return json({ connected: opts.connected ?? true });
        if (url === `/api/kifli/search?q=${encodeURIComponent("tejföl")}`) return json([TOLLE_FOUND]);
        if (url === "/api/kifli/products/75111") return json(TOLLE_DETAILS);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        await gate;
        if (opts.putStatus) return json({ detail: "boom" }, opts.putStatus);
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
  await screen.findAllByTestId("plan-days");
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
async function openPanel(cardName: string, meal: string, title: string) {
  const r = row(cardName, meal);
  await within(r).findByText(title);
  await userEvent.click(chip(r, title));
  return screen.getByRole("dialog");
}
// Opens the override editor from an open panel and waits for its rows (or the empty / error text).
async function openEditor(dlg: HTMLElement) {
  await userEvent.click(within(dlg).getByRole("button", { name: EDITOR }));
  const ed = within(dlg).getByRole("region", { name: EDITOR });
  await vi.waitFor(() => expect(within(ed).queryByText("Betöltés…")).toBeNull());
  return ed;
}
const editorOf = (dlg: HTMLElement) => within(dlg).queryByRole("region", { name: EDITOR });
const names = (ed: HTMLElement) =>
  within(ed)
    .queryAllByRole("textbox", { name: /^Hozzávaló neve/ })
    .map((i) => (i as HTMLInputElement).value);
const amount = (ed: HTMLElement, label: string) => within(ed).getByRole("textbox", { name: `Mennyiség: ${label}` }) as HTMLInputElement;
const recipeGets = (id: number) => calls.filter((c) => c.method === "GET" && c.url === `/api/recipes/${id}`).length;
const dishWrites = () => calls.filter((c) => c.method !== "GET" && c.url.startsWith("/api/recipes"));
const servingsValue = (dlg: HTMLElement) => dlg.querySelector("[data-servings]")?.textContent;
const more = (dlg: HTMLElement) => within(within(dlg).getByRole("group", { name: "Adag" })).getByRole("button", { name: "Több" });
const save = (ed: HTMLElement) => userEvent.click(within(ed).getByRole("button", { name: SAVE }));
const editorClosed = (dlg: HTMLElement) => vi.waitFor(() => expect(editorOf(dlg)).toBeNull());

describe("PlanPage: ingredient override for one occasion", () => {
  it("the panel offers the editor; it opens in the same, wider sheet, starts from the dish's list and hides the other controls", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(dlg.className).toContain("sm:max-w-md");
    const button = within(dlg).getByRole("button", { name: EDITOR });
    expect(button).toHaveClass("min-h-10");
    expect(recipeGets(1)).toBe(0); // nothing is fetched until the editor opens

    const ed = await openEditor(dlg);
    expect(screen.getByRole("dialog")).toBe(dlg);
    expect(dlg.className).toContain("sm:max-w-2xl");
    expect(dlg.className).not.toContain("sm:max-w-md");
    expect(within(ed).getByRole("heading", { name: EDITOR })).toBeInTheDocument();
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(amount(ed, "Csirkemell").value).toBe("60");
    expect(within(ed).getByRole("group", { name: "Kifli termék: Tejföl" })).toHaveTextContent("Mizo tejföl 20%");
    expect(within(ed).getByRole("button", { name: "Hozzávaló hozzáadása" })).toBeInTheDocument();
    expect(within(ed).getByRole("button", { name: SAVE })).toBeInTheDocument();
    expect(within(ed).getByRole("button", { name: "Mégse" })).toBeInTheDocument();
    expect(recipeGets(1)).toBe(1);
    // While editing, the panel's other controls are hidden.
    expect(within(dlg).queryByRole("group", { name: "Adag" })).toBeNull();
    expect(within(dlg).queryByRole("group", { name: "Ki főzi?" })).toBeNull();
    expect(within(dlg).queryByRole("link", { name: "Étel szerkesztése" })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: "Eltávolítás innen" })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: EDITOR })).toBeNull();
    expect(puts).toHaveLength(0);
  });

  it("saves a changed amount and a left-out ingredient for this placement only; the dish and its other placement keep the original list, also after a reload", async () => {
    stubBackend({
      slots: [slot(TODAY, "ebed", [place(1, { servings: 6 }), place(2), leftover(3)]), slot("2030-03-07", "vacsora", [place(1)])],
    });
    const first = renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    let ed = await openEditor(dlg);
    await userEvent.clear(amount(ed, "Csirkemell"));
    await userEvent.type(amount(ed, "Csirkemell"), "40");
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Vöröshagyma" }));
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl"]);
    await save(ed);

    const OVERRIDE = [{ ...CHICKEN, amount: 40 }, SOUR_CREAM];
    expect(puts).toEqual([
      {
        url: "/api/plan/2030-03-06/ebed",
        body: { not_cooking: false, entries: [place(1, { servings: 6, ingredients: OVERRIDE }), place(2), leftover(3)] },
      },
    ]);
    // Back to the panel, same sheet.
    await editorClosed(dlg);
    expect(screen.getByRole("dialog")).toBe(dlg);
    expect(servingsValue(dlg)).toBe("6");
    expect(within(dlg).getByRole("button", { name: EDITOR })).toBeEnabled();
    expect(dlg.className).toContain("sm:max-w-md");
    expect(dishWrites()).toEqual([]);

    // Reopening on the same placement starts from the override, without fetching the dish.
    ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl"]);
    expect(amount(ed, "Csirkemell").value).toBe("40");
    expect(recipeGets(1)).toBe(1);
    await userEvent.click(within(ed).getByRole("button", { name: "Mégse" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    // The other placement of the same dish still shows the dish's list.
    dlg = await openPanel(HOLNAP, "Vacsora", "Paprikás csirke");
    ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(amount(ed, "Csirkemell").value).toBe("60");
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    first.unmount();
    renderPlan();
    await loaded();
    const gets = recipeGets(1);
    dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl"]);
    expect(amount(ed, "Csirkemell").value).toBe("40");
    expect(recipeGets(1)).toBe(gets);
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
    dlg = await openPanel(HOLNAP, "Vacsora", "Paprikás csirke");
    ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(puts).toHaveLength(1);
    expect(store.get("2030-03-07|vacsora")!.entries).toEqual([place(1)]);
    expect(dishWrites()).toEqual([]);
  });

  it("an override with every ingredient removed is saved and reloaded as [], not as no override", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    const first = renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    for (const label of ["Csirkemell", "Tejföl", "Vöröshagyma"]) {
      await userEvent.click(within(ed).getByRole("button", { name: `Eltávolítás: ${label}` }));
    }
    expect(names(ed)).toEqual([]);
    expect(within(ed).getByText(EMPTY)).toBeInTheDocument();
    await save(ed);
    expect(puts[0].body).toEqual({ not_cooking: false, entries: [place(1, { ingredients: [] })] });
    await editorClosed(dlg);

    first.unmount();
    renderPlan();
    await loaded();
    const gets = recipeGets(1);
    const again = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed2 = await openEditor(again);
    expect(names(ed2)).toEqual([]);
    expect(within(ed2).getByText(EMPTY)).toBeInTheDocument();
    expect(recipeGets(1)).toBe(gets); // [] is an override: the dish is not fetched
  });

  it("a dish with no ingredients starts empty; an added home ingredient is saved", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(2)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Lecsó");
    const ed = await openEditor(dlg);
    expect(names(ed)).toEqual([]);
    expect(within(ed).getByText(EMPTY)).toBeInTheDocument();
    await userEvent.click(within(ed).getByRole("button", { name: "Hozzávaló hozzáadása" }));
    expect(within(ed).queryByText(EMPTY)).toBeNull();
    await userEvent.type(within(ed).getByRole("textbox", { name: "Hozzávaló neve (1.)" }), "Só");
    await save(ed);
    expect(puts[0].body).toEqual({ not_cooking: false, entries: [place(2, { ingredients: [SALT] })] });
    await editorClosed(dlg);
  });

  // Changed by M2 feature 11 (11-override-indicator-and-reset.md): saving the list unchanged sends nothing,
  // so it never creates an override (and a "módosított" marker) equal to the dish.
  it("saving the dish's list unchanged sends nothing and closes the editor", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await save(ed);
    await editorClosed(dlg);
    expect(puts).toHaveLength(0);
    expect(store.get(`${TODAY}|ebed`)!.entries).toEqual([place(1)]);
  });

  it("swaps a Kifli product as in the dish editor and saves the new snapshot", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await userEvent.click(within(within(ed).getByRole("group", { name: "Kifli termék: Tejföl" })).getByRole("button", { name: "Másik termék" }));
    await userEvent.type(within(ed).getByRole("searchbox", { name: "Kifli keresés: Tejföl" }), "tejföl");
    const tejfolRow = within(ed).getByRole("group", { name: "Forrás: Tejföl" }).closest("li") as HTMLElement;
    await userEvent.click(within(tejfolRow).getByRole("button", { name: "Keresés" }));
    await userEvent.click(await within(ed).findByRole("button", { name: /Tolle tejföl 20%/ }));
    await vi.waitFor(() => expect(within(ed).getByRole("group", { name: "Kifli termék: Tejföl" })).toHaveTextContent("Tolle tejföl 20%"));
    await save(ed);
    expect(puts[0].body.entries).toEqual([place(1, { ingredients: [CHICKEN, { ...SOUR_CREAM, kifli_product: TOLLE_LINKED }, ONION] })]);
    expect(dishWrites()).toEqual([]);
  });

  it("with Kifli not connected the search shows the connect prompt, and a Kifli ingredient without a product is not saved", async () => {
    stubBackend({ connected: false, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await userEvent.click(within(within(ed).getByRole("group", { name: "Forrás: Vöröshagyma" })).getByRole("button", { name: "Kifli" }));
    expect(await within(ed).findByText(PROMPT)).toBeInTheDocument();
    await save(ed);
    expect(within(ed).getByRole("alert")).toHaveTextContent("Vöröshagyma: válassz Kifli terméket.");
    expect(puts).toHaveLength(0);
    expect(editorOf(dlg)).not.toBeNull();
  });

  it("validates like the dish editor and saves nothing while a row is invalid", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await userEvent.clear(amount(ed, "Csirkemell"));
    await userEvent.type(amount(ed, "Csirkemell"), "0");
    await save(ed);
    expect(within(ed).getByRole("alert")).toHaveTextContent("Csirkemell: a mennyiség legyen 0-nál nagyobb.");
    await userEvent.clear(amount(ed, "Csirkemell"));
    await userEvent.type(amount(ed, "Csirkemell"), "40");
    await userEvent.clear(amount(ed, "Tejföl"));
    await save(ed);
    expect(within(ed).getByRole("alert")).toHaveTextContent("Tejföl: a Kifliről rendelt hozzávalóhoz mennyiség kell.");
    await userEvent.type(amount(ed, "Tejföl"), "2");
    await userEvent.click(within(ed).getByRole("button", { name: "Hozzávaló hozzáadása" }));
    await save(ed);
    expect(within(ed).getByRole("alert")).toHaveTextContent("Minden hozzávalónak kell név.");
    expect(puts).toHaveLength(0);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("Mégse discards the edits without saving; the next opening starts from the dish again", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    let ed = await openEditor(dlg);
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Vöröshagyma" }));
    await userEvent.click(within(ed).getByRole("button", { name: "Mégse" }));
    expect(editorOf(dlg)).toBeNull();
    expect(within(dlg).getByRole("group", { name: "Adag" })).toBeInTheDocument();
    ed = await openEditor(dlg);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(puts).toHaveLength(0);
  });

  it("when the dish cannot be loaded, shows an error and offers only Mégse", async () => {
    stubBackend({ recipeFails: true, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(dlg).getByRole("button", { name: EDITOR }));
    const ed = within(dlg).getByRole("region", { name: EDITOR });
    expect(await within(ed).findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(within(ed).queryByRole("button", { name: SAVE })).toBeNull();
    expect(within(ed).queryByRole("button", { name: "Hozzávaló hozzáadása" })).toBeNull();
    await userEvent.click(within(ed).getByRole("button", { name: "Mégse" }));
    expect(editorOf(dlg)).toBeNull();
    expect(puts).toHaveLength(0);
  });

  it("disables the editor while saving and sends one PUT", async () => {
    stubBackend({ holdPut: true, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Vöröshagyma" }));
    await save(ed);
    expect(within(ed).getByRole("button", { name: SAVE })).toBeDisabled();
    expect(within(ed).getByRole("button", { name: "Mégse" })).toBeDisabled();
    expect(within(ed).getByRole("button", { name: "Hozzávaló hozzáadása" })).toBeDisabled();
    expect(within(ed).getByRole("button", { name: "Eltávolítás: Csirkemell" })).toBeDisabled();
    expect(amount(ed, "Csirkemell")).toBeDisabled();
    await save(ed);
    expect(puts).toHaveLength(1);
    await act(async () => {
      release();
    });
    await editorClosed(dlg);
    expect(store.get(`${TODAY}|ebed`)!.entries).toEqual([place(1, { ingredients: [CHICKEN, SOUR_CREAM] })]);
  });

  it("a save that ends after the sheet was closed still updates the page", async () => {
    stubBackend({ holdPut: true, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Csirkemell" }));
    await save(ed);
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      release();
    });
    await vi.waitFor(() => expect(chip(row(MA, "Ebéd"), "Paprikás csirke")).toBeEnabled());
    expect(screen.queryByRole("dialog")).toBeNull(); // the late answer does not reopen anything
    const gets = recipeGets(1);
    dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed2 = await openEditor(dlg);
    expect(names(ed2)).toEqual(["Tejföl", "Vöröshagyma"]);
    expect(recipeGets(1)).toBe(gets);
  });

  it("on a failed save shows the error in the editor and keeps the edits", async () => {
    stubBackend({ putStatus: 500, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Vöröshagyma" }));
    await save(ed);
    expect(await within(ed).findByRole("alert")).toHaveTextContent("A kérés nem sikerült (500).");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl"]);
    expect(within(ed).getByRole("button", { name: SAVE })).toBeEnabled();
    expect(store.get(`${TODAY}|ebed`)!.entries).toEqual([place(1)]);
  });

  it("a 422 shows the field error message", async () => {
    stubBackend({ putStatus: 422, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const ed = await openEditor(dlg);
    // Changed by M2 feature 11: an unchanged list sends nothing, so change something to reach the PUT.
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: Vöröshagyma" }));
    await save(ed);
    expect(await within(ed).findByRole("alert")).toHaveTextContent(
      "Néhány mező hibás. Ellenőrizd a neveket, a mennyiségeket és a mértékegységeket.",
    );
    expect(editorOf(dlg)).not.toBeNull();
  });

  it("the editor button is disabled while another change to the slot is saving", async () => {
    stubBackend({ holdPut: true, slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(more(dlg));
    expect(within(dlg).getByRole("button", { name: EDITOR })).toBeDisabled();
    await act(async () => {
      release();
    });
    await vi.waitFor(() => expect(within(dlg).getByRole("button", { name: EDITOR })).toBeEnabled());
  });

  it("is not offered for a leftovers entry", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [leftover(1)])] });
    renderPlan();
    await loaded();
    await userEvent.click(await within(row(MA, "Ebéd")).findByText("Maradék: Paprikás csirke"));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: EDITOR })).toBeNull();
  });
});

describe("PlanPage: other slot changes keep an existing override", () => {
  const OV = [{ ...CHICKEN, amount: 40 }, SALT];

  it("servings and cook changes, on the overridden placement or another one, send the override back unchanged", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV }), place(2)])] });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Lecsó");
    await userEvent.click(more(dlg));
    expect(puts[0].body.entries).toEqual([place(1, { ingredients: OV }), place(2, { servings: 5 })]);
    await vi.waitFor(() => expect(more(dlg)).toBeEnabled());
    await userEvent.click(within(within(dlg).getByRole("group", { name: "Ki főzi?" })).getByRole("button", { name: "Anna" }));
    expect(puts[1].body.entries).toEqual([place(1, { ingredients: OV }), place(2, { servings: 5, cook: "p_anna" })]);
    await vi.waitFor(() => expect(more(dlg)).toBeEnabled());
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));

    dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(more(dlg));
    expect(puts[2].body.entries).toEqual([place(1, { servings: 5, ingredients: OV }), place(2, { servings: 5, cook: "p_anna" })]);
    await vi.waitFor(() => expect(more(dlg)).toBeEnabled());
    await userEvent.click(within(within(dlg).getByRole("group", { name: "Ki főzi?" })).getByRole("button", { name: "Anna" }));
    expect(puts[3].body.entries).toEqual([
      place(1, { servings: 5, cook: "p_anna", ingredients: OV }),
      place(2, { servings: 5, cook: "p_anna" }),
    ]);
  });

  it("removing another placement and adding a dish keep the override; an empty override stays []", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV }), place(2), place(3, { ingredients: [] })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Lecsó");
    await userEvent.click(within(dlg).getByRole("button", { name: "Eltávolítás innen" }));
    expect(puts[0].body.entries).toEqual([place(1, { ingredients: OV }), place(3, { ingredients: [] })]);
    await vi.waitFor(() => expect(within(row(MA, "Ebéd")).queryByText("Lecsó")).toBeNull());

    await userEvent.click(within(row(MA, "Ebéd")).getByRole("button", { name: /: étel hozzáadása$/ }));
    const picker = screen.getByRole("dialog");
    await userEvent.click(within(within(picker).getByRole("group", { name: "Összes étel" })).getByRole("button", { name: "Lecsó" }));
    expect(puts[1].body.entries).toEqual([place(1, { ingredients: OV }), place(3, { ingredients: [] }), place(2)]);
    expect("ingredients" in puts[1].body.entries[2]).toBe(false);
  });
});
