// Spec: docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { KifliSwitchContext } from "../lib/kifliSwitch";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const EDITOR = "Hozzávalók ennél az alkalomnál";
const SAVE = "Mentés ennél az alkalomnál";

const MEALS = [{ id: "ebed", name: "Ebéd" }];
const ONE = [{ id: "me", name: "Én" }];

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
const RECIPES = { 1: recipe(1, "Paprikás csirke", [CHICKEN, SOUR_CREAM, ONION]) } as Record<number, ReturnType<typeof recipe>>;
const DISHES = [summary(1, "Paprikás csirke", 3)];

interface Entry {
  leftover: boolean;
  dish: number | null;
  servings: number | null;
  cook: string | null;
  ingredients?: unknown[] | null;
  ordered?: boolean;
}
interface Slot {
  date: string;
  meal: string;
  not_cooking: boolean;
  entries: Entry[];
}
const place = (dish: number, over: Partial<Entry> = {}): Entry => ({ leftover: false, dish, servings: null, cook: null, ...over });
const slot = (entries: Entry[]): Slot => ({ date: TODAY, meal: "ebed", not_cooking: false, entries });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// In-memory backend: PUT replaces the slot and echoes it, as the real API stores an override as given.
let store: Map<string, Slot>;
let puts: { url: string; body: { not_cooking: boolean; entries: Entry[] } }[];
let calls: { method: string; url: string }[];

function stubBackend(slots: Slot[]) {
  store = new Map(slots.map((s) => [`${s.date}|${s.meal}`, s]));
  puts = [];
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(ONE);
        if (url === "/api/recipes") return json(DISHES);
        const r = url.match(/^\/api\/recipes\/(\d+)$/);
        if (r) return json(RECIPES[Number(r[1])]);
        if (url === "/api/kifli/status") return json({ connected: false });
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        const saved: Slot = { date: p[1], meal: p[2], not_cooking: body.not_cooking, entries: body.entries };
        store.set(`${p[1]}|${p[2]}`, saved);
        return json(saved);
      }
      return json({ detail: "unexpected" }, 405);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPlan(on = false) {
  return render(
    <KifliSwitchContext.Provider value={on}>
      <MemoryRouter>
        <PlanPage today={TODAY} />
      </MemoryRouter>
    </KifliSwitchContext.Provider>,
  );
}

async function openEditor() {
  await screen.findAllByTestId("plan-days");
  const card = within(screen.getByTestId("plan-days")).getByRole("region", { name: MA });
  const row = within(card).getByRole("group", { name: "Ebéd" });
  await within(row).findByText("Paprikás csirke");
  await userEvent.click(within(row).getByText("Paprikás csirke").closest('[data-kind="dish"]') as HTMLElement);
  const dlg = screen.getByRole("dialog");
  await userEvent.click(within(dlg).getByRole("button", { name: EDITOR }));
  const ed = within(dlg).getByRole("region", { name: EDITOR });
  await vi.waitFor(() => expect(within(ed).queryByText("Betöltés…")).toBeNull());
  await act(async () => {});
  return { dlg, ed };
}

const names = (ed: HTMLElement) =>
  within(ed)
    .queryAllByRole("textbox", { name: /^Hozzávaló neve/ })
    .map((i) => (i as HTMLInputElement).value);
const amount = (ed: HTMLElement, label: string) => within(ed).getByRole("textbox", { name: `Mennyiség: ${label}` });
const save = (ed: HTMLElement) => userEvent.click(within(ed).getByRole("button", { name: SAVE }));
const editorClosed = (dlg: HTMLElement) => vi.waitFor(() => expect(within(dlg).queryByRole("region", { name: EDITOR })).toBeNull());
const kifliCalls = () => calls.filter((c) => c.url.startsWith("/api/kifli/"));

function expectNoKifli(ed: HTMLElement) {
  expect(within(ed).queryAllByRole("group", { name: /^Forrás/ })).toEqual([]);
  expect(within(ed).queryAllByRole("button", { name: "Otthon" })).toEqual([]);
  expect(within(ed).queryAllByRole("button", { name: "Kifli" })).toEqual([]);
  expect(within(ed).queryAllByRole("group", { name: /^Kifli termék/ })).toEqual([]);
  expect(within(ed).queryAllByRole("searchbox")).toEqual([]);
  expect(document.body.textContent).not.toMatch(/kifli|csatlakoz/i);
  expect(document.body.textContent).not.toContain(SOUR_CREAM_OUT.name);
}

describe("Override editor with Kifli off", () => {
  it("starts from the dish's list as plain rows and asks nothing of Kifli", async () => {
    stubBackend([slot([place(1)])]);
    renderPlan();
    const { ed } = await openEditor();
    expect(names(ed)).toEqual(["Csirkemell", "Tejföl", "Vöröshagyma"]);
    expect(amount(ed, "Tejföl")).toHaveValue("2");
    expectNoKifli(ed);
    expect(kifliCalls()).toEqual([]);
  });

  it("saving the dish's list unchanged sends nothing: the hidden link doesn't count as a difference", async () => {
    stubBackend([slot([place(1)])]);
    renderPlan();
    const { dlg, ed } = await openEditor();
    await save(ed);
    await editorClosed(dlg);
    expect(puts).toEqual([]);
  });

  it("a changed amount on the linked ingredient saves the override with its source and product", async () => {
    stubBackend([slot([place(1)])]);
    renderPlan();
    const { dlg, ed } = await openEditor();
    await userEvent.clear(amount(ed, "Tejföl"));
    await userEvent.type(amount(ed, "Tejföl"), "3");
    await save(ed);
    await editorClosed(dlg);
    expect(puts).toHaveLength(1);
    expect(puts[0].body.entries).toEqual([place(1, { ingredients: [CHICKEN, { ...SOUR_CREAM, amount: 3 }, ONION] })]);
    expect(kifliCalls()).toEqual([]);
  });

  it("clearing the linked ingredient's amount blocks the save with a message that doesn't mention Kifli", async () => {
    stubBackend([slot([place(1)])]);
    renderPlan();
    const { ed } = await openEditor();
    await userEvent.clear(amount(ed, "Tejföl"));
    await save(ed);
    const alert = await within(ed).findByRole("alert");
    expect(alert).toHaveTextContent("Tejföl: adj meg mennyiséget.");
    expect(alert.textContent).not.toMatch(/kifli/i);
    expect(puts).toEqual([]);
  });

  it("an existing override with a linked ingredient opens as plain rows; an added row is saved as home and the link is kept", async () => {
    const OV = [SOUR_CREAM, SALT];
    stubBackend([slot([place(1, { ingredients: OV })])]);
    renderPlan();
    const { dlg, ed } = await openEditor();
    expect(names(ed)).toEqual(["Tejföl", "Só"]);
    expectNoKifli(ed);
    // Adding a row and removing it again is no change.
    await userEvent.click(within(ed).getByRole("button", { name: "Hozzávaló hozzáadása" }));
    await userEvent.click(within(ed).getByRole("button", { name: "Eltávolítás: 3. hozzávaló" }));
    await save(ed);
    await editorClosed(dlg);
    expect(puts).toEqual([]);
    // Reopen, add a home row, save.
    const again = await openEditor();
    await userEvent.click(within(again.ed).getByRole("button", { name: "Hozzávaló hozzáadása" }));
    expectNoKifli(again.ed);
    await userEvent.type(within(again.ed).getByRole("textbox", { name: "Hozzávaló neve (3.)" }), "Bors");
    await save(again.ed);
    await editorClosed(again.dlg);
    expect(puts).toHaveLength(1);
    expect(puts[0].body.entries).toEqual([
      place(1, { ingredients: [SOUR_CREAM, SALT, { name: "Bors", amount: null, unit: null, source: "home", kifli_product: null }] }),
    ]);
    expect(kifliCalls()).toEqual([]);
  });
});

describe("Override editor with Kifli on (explicit provider)", () => {
  it("shows the source choice and the product card as before", async () => {
    stubBackend([slot([place(1)])]);
    renderPlan(true);
    const { ed } = await openEditor();
    expect(within(ed).getByRole("group", { name: "Forrás: Tejföl" })).toBeInTheDocument();
    expect(within(ed).getByRole("group", { name: "Kifli termék: Tejföl" })).toHaveTextContent(SOUR_CREAM_OUT.name);
  });
});
