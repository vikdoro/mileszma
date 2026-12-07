// Spec: docs/milestones/04-kifli-switch/03-plan-page-without-kifli.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { KifliSwitchContext } from "../lib/kifliSwitch";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const HOLNAP = "Holnap · csütörtök, márc. 7.";

const SHOP = "Bevásárlás tervezése";
const MARKER = "✓ megrendelve";
const STATUS = "Megrendelve a Kifliről, a következő bevásárlásból kimarad.";
const HINT = "Ha az adagot vagy a hozzávalókat módosítod, újra bekerül a bevásárlásba.";
const CLEAR = "Megrendelt jelölés törlése";
const OV_MARKER = "módosított hozzávalók";
const KIFLI_WORDING = /kifli|bevásárl|megrendel|kosár/i;

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "ebed", name: "Ebéd" },
  { id: "vacsora", name: "Vacsora" },
];
const TWO = [
  { id: "me", name: "Én" },
  { id: "p_anna", name: "Anna" },
];

const LINKED = { name: "Csirkemell", amount: 40, unit: "dkg", source: "kifli", kifli_product: { id: 1, name: "Csirkemell filé", price: 2990, unit: "kg", pack_size: 1, in_stock: true } };
const OV = [LINKED];

const DISHES = [
  { id: 1, title: "Paprikás csirke" },
  { id: 2, title: "Lecsó" },
  { id: 3, title: "Rizs" },
].map((d) => ({ ...d, servings: 4, ingredient_count: 1, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none" }));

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
const place = (dish: number, over: Partial<Entry> = {}): Entry => ({ leftover: false, dish, servings: null, cook: null, ingredients: null, ordered: false, ...over });
const leftover = (dish: number | null, over: Partial<Entry> = {}): Entry => ({ leftover: true, dish, servings: null, cook: null, ingredients: null, ordered: false, ...over });
const slot = (date: string, meal: string, entries: Entry[]): Slot => ({ date, meal, not_cooking: false, entries });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// In-memory backend applying the server's ordered rule (M3 feature 3, unchanged with Kifli off: backend feature 1):
// a placement stays ordered only when sent back with `ordered: true`, same dish, same effective servings and override.
let store: Map<string, Slot>;
let puts: { url: string; body: { not_cooking: boolean; entries: Entry[] } }[];
let urls: string[];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function stubBackend(opts: { slots?: Slot[]; team?: typeof TWO } = {}) {
  store = new Map((opts.slots ?? []).map((s) => [`${s.date}|${s.meal}`, s]));
  puts = [];
  urls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(opts.team ?? TWO);
        if (url === "/api/recipes") return json(DISHES);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "Not Found" }, 404);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        const key = `${p[1]}|${p[2]}`;
        const before = store.get(key)?.entries ?? [];
        const entries = (body.entries as Entry[]).map((e) => {
          const out = { ...e, ingredients: e.leftover ? null : (e.ingredients ?? null) };
          if (e.leftover) return { ...out, ordered: false };
          const old = before.find((o) => !o.leftover && o.dish === e.dish);
          const kept = e.ordered === true && !!old && (old.servings ?? 4) === (e.servings ?? 4) && same(old.ingredients, e.ingredients);
          return { ...out, ordered: kept };
        });
        const saved: Slot = { date: p[1], meal: p[2], not_cooking: body.not_cooking, entries };
        if (saved.not_cooking || saved.entries.length) store.set(key, saved);
        else store.delete(key);
        return json(saved);
      }
      return json({ detail: "Not Found" }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPlan(on: boolean, path = "/") {
  return render(
    <KifliSwitchContext.Provider value={on}>
      <MemoryRouter initialEntries={[path]}>
        <PlanPage today={TODAY} />
      </MemoryRouter>
    </KifliSwitchContext.Provider>,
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
const marker = (c: HTMLElement) => c.querySelector("[data-ordered]");
async function openPanel(cardName: string, meal: string, title: string) {
  const r = row(cardName, meal);
  await within(r).findByText(title);
  await userEvent.click(chip(r, title));
  return screen.getByRole("dialog");
}
const close = (dlg: HTMLElement) => userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
const lastPut = () => puts[puts.length - 1];
const settle = () =>
  vi.waitFor(() =>
    expect(
      within(screen.getByTestId("plan-days"))
        .queryAllByRole("button", { name: /étel hozzáadása$/ })
        .every((b) => !(b as HTMLButtonElement).disabled),
    ).toBe(true),
  );
const kifliOrShoppingRequests = () => urls.filter((u) => u.startsWith("/api/kifli") || u.startsWith("/api/shopping"));

describe("PlanPage with Kifli off: header", () => {
  it("has no shopping button; the meals and team buttons stay", async () => {
    stubBackend();
    renderPlan(false);
    await loaded();
    expect(screen.queryByRole("link", { name: SHOP })).toBeNull();
    expect(screen.queryByText(SHOP)).toBeNull();
    expect(screen.getByRole("button", { name: "Étkezések (3)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(KIFLI_WORDING);
    expect(kifliOrShoppingRequests()).toEqual([]);
  });
});

describe("PlanPage with Kifli off: chips", () => {
  it("an ordered placement's chip looks like an unordered one", async () => {
    stubBackend({
      slots: [
        slot(TODAY, "ebed", [place(1, { ordered: true }), place(2), leftover(3, { ordered: true })]),
        slot("2030-03-07", "vacsora", [place(2, { ordered: true })]),
      ],
    });
    renderPlan(false);
    await loaded();
    const ebed = row(MA, "Ebéd");
    await within(ebed).findByText("Paprikás csirke");
    const ordered = chip(ebed, "Paprikás csirke");
    expect(marker(ordered)).toBeNull();
    expect(ordered.textContent).toBe("Paprikás csirke");
    expect(ordered.children).toHaveLength(1);
    expect(ordered).toHaveAccessibleName("Paprikás csirke");
    expect(ordered.className).toBe(chip(ebed, "Lecsó").className);
    expect(marker(chip(row(HOLNAP, "Vacsora"), "Lecsó"))).toBeNull();
    expect(document.querySelector("[data-ordered]")).toBeNull();
    expect(document.body.textContent).not.toContain("megrendelve");
  });

  it("note and override marker stay as they are, with nothing between them", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { servings: 6, cook: "p_anna", ingredients: OV, ordered: true })])] });
    renderPlan(false);
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    const c = chip(row(MA, "Ebéd"), "Paprikás csirke");
    expect([...c.children].map((e) => e.textContent)).toEqual(["Paprikás csirke", "6 adag · Anna", OV_MARKER]);
    expect(c.lastElementChild).toBe(c.querySelector("[data-override]"));
    expect(c.textContent).not.toContain(MARKER);
  });
});

describe("PlanPage with Kifli off: dish panel", () => {
  it("an ordered placement's panel has no ordered status and reads like an unordered one", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true })]), slot(TODAY, "vacsora", [place(1)])] });
    renderPlan(false);
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).queryByText(STATUS)).toBeNull();
    expect(within(dlg).queryByText(HINT)).toBeNull();
    expect(within(dlg).queryByRole("button", { name: CLEAR })).toBeNull();
    expect(dlg.textContent).not.toMatch(KIFLI_WORDING);
    expect(within(dlg).getByRole("group", { name: "Adag" })).toBeInTheDocument();
    expect(within(dlg).getByRole("group", { name: "Ki főzi?" })).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Hozzávalók ennél az alkalomnál" })).toBeInTheDocument();
    const orderedBody = dlg.querySelector("h2")!.parentElement!.innerHTML.replace(/Ebéd/g, "MEAL");
    await close(dlg);

    dlg = await openPanel(MA, "Vacsora", "Paprikás csirke");
    expect(dlg.querySelector("h2")!.parentElement!.innerHTML.replace(/Vacsora/g, "MEAL")).toBe(orderedBody);
    expect(puts).toHaveLength(0);
    expect(kifliOrShoppingRequests()).toEqual([]);
  });

  it("the dish picker and a leftovers panel show no Kifli or shopping wording", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), leftover(2)])] });
    renderPlan(false);
    await loaded();
    const r = row(MA, "Ebéd");
    await within(r).findByText("Paprikás csirke");
    await userEvent.click(within(r).getByRole("button", { name: /: étel hozzáadása$/ }));
    let dlg = screen.getByRole("dialog");
    expect(dlg.textContent).not.toMatch(KIFLI_WORDING);
    await close(dlg);
    await userEvent.click(within(r).getByText("Maradék: Lecsó"));
    dlg = screen.getByRole("dialog");
    expect(dlg.textContent).not.toMatch(KIFLI_WORDING);
    expect(kifliOrShoppingRequests()).toEqual([]);
  });
});

describe("PlanPage with Kifli off: stored markers are kept", () => {
  it("changing the cook sends every ordered flag back unchanged and the server keeps them", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), place(2, { ordered: true }), leftover(3)])] });
    renderPlan(false);
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(within(dlg).getByRole("group", { name: "Ki főzi?" })).getByRole("button", { name: "Anna" }));
    expect(puts).toHaveLength(1);
    expect(lastPut().body).toEqual({
      not_cooking: false,
      entries: [place(1, { cook: "p_anna", ordered: true }), place(2, { ordered: true }), leftover(3)],
    });
    await settle();
    expect(store.get(`${TODAY}|ebed`)!.entries.map((e) => e.ordered)).toEqual([true, true, false]);
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
    expect(within(dlg).queryByText(STATUS)).toBeNull();
  });

  it("adding a dish and removing another keep the remaining flags", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), place(2, { ordered: true })])] });
    renderPlan(false);
    await loaded();
    const r = row(MA, "Ebéd");
    await within(r).findByText("Paprikás csirke");
    await userEvent.click(within(r).getByRole("button", { name: /: étel hozzáadása$/ }));
    const picker = screen.getByRole("dialog");
    await userEvent.click(within(picker).getByRole("group", { name: "Összes étel" }).querySelector('[data-result="3"]') as HTMLElement);
    expect(lastPut().body.entries).toEqual([place(1, { ordered: true }), place(2, { ordered: true }), { leftover: false, dish: 3, servings: null, cook: null }]);
    await within(r).findByText("Rizs");
    await settle();

    const dlg = await openPanel(MA, "Ebéd", "Lecsó");
    await userEvent.click(within(dlg).getByRole("button", { name: "Eltávolítás innen" }));
    expect(lastPut().body.entries).toEqual([place(1, { ordered: true }), place(3)]);
    await settle();
    expect(store.get(`${TODAY}|ebed`)!.entries.map((e) => [e.dish, e.ordered])).toEqual([
      [1, true],
      [3, false],
    ]);
  });

  it("a marker kept while off shows again when the page is opened with Kifli on", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true })])] });
    const view = renderPlan(false);
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(within(dlg).getByRole("group", { name: "Ki főzi?" })).getByRole("button", { name: "Anna" }));
    await settle();
    view.unmount();

    renderPlan(true);
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))!.textContent).toBe(MARKER);
  });
});

describe("PlanPage with Kifli on (explicit provider)", () => {
  it("shows the shopping button, the chip marker and the panel status as before", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true })])] });
    renderPlan(true, "/?tol=2030-03-04&ig=2030-03-10");
    await loaded();
    expect(screen.getByRole("link", { name: SHOP })).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-10");
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))!.textContent).toBe(MARKER);
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(within(dlg).getByText(HINT)).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: CLEAR })).toBeEnabled();
  });
});
