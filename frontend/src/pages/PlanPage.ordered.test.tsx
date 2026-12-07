// Spec: docs/milestones/03-kifli-order/10-ordered-marker-in-the-plan.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MA = "Ma · szerda, márc. 6.";
const HOLNAP = "Holnap · csütörtök, márc. 7.";
const TEGNAP = "Tegnap · kedd, márc. 5.";

const MARKER = "✓ megrendelve"; // chip marker text (the ✓ is aria-hidden)
const STATUS = "Megrendelve a Kifliről, a következő bevásárlásból kimarad.";
const HINT = "Ha az adagot vagy a hozzávalókat módosítod, újra bekerül a bevásárlásba.";
const CLEAR = "Megrendelt jelölés törlése";
const OV_MARKER = "módosított hozzávalók"; // M2 feature 11
const RESET = "Eredeti hozzávalók visszaállítása";
const YES = "Igen, visszaállítom";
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

const CHICKEN = { name: "Csirkemell", amount: 40, unit: "dkg", source: "home", kifli_product: null };
const OV = [CHICKEN];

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
// Entries as the server returns them: every key present.
const place = (dish: number, over: Partial<Entry> = {}): Entry => ({ leftover: false, dish, servings: null, cook: null, ingredients: null, ordered: false, ...over });
const leftover = (dish: number | null, over: Partial<Entry> = {}): Entry => ({ leftover: true, dish, servings: null, cook: null, ingredients: null, ordered: false, ...over });
const slot = (date: string, meal: string, entries: Entry[]): Slot => ({ date, meal, not_cooking: false, entries });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// An in-memory backend. PUT /api/plan/... replaces a slot and answers with it, applying the server's ordered rule
// (03-ordered-markers-on-placements.md): a placement stays ordered only when the body sends `ordered: true`, the slot
// as stored holds a placement of the same dish, and its effective servings (null = the dish's 4) and override are
// unchanged. Leftovers are never ordered. `holdPut` keeps every plan PUT pending until `release()`.
let store: Map<string, Slot>;
let puts: { url: string; body: { not_cooking: boolean; entries: Entry[] } }[];
let release: () => void;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function stubBackend(opts: { slots?: Slot[]; team?: typeof ONE; holdPut?: boolean; putStatus?: number } = {}) {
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
        if (opts.putStatus) return json({ detail: "boom" }, opts.putStatus);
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
      return json({ detail: "unexpected" }, 405);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPlan(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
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
const marker = (c: HTMLElement) => c.querySelector("[data-ordered]");
async function openPanel(cardName: string, meal: string, title: string) {
  const r = row(cardName, meal);
  await within(r).findByText(title);
  await userEvent.click(chip(r, title));
  return screen.getByRole("dialog");
}
const close = (dlg: HTMLElement) => userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
const more = (dlg: HTMLElement) => within(within(dlg).getByRole("group", { name: "Adag" })).getByRole("button", { name: "Több" });
const lastPut = () => puts[puts.length - 1];
const settle = () => vi.waitFor(() => expect(within(screen.getByTestId("plan-days")).queryAllByRole("button", { name: /étel hozzáadása$/ }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true));

describe("PlanPage: ordered marker on the chip", () => {
  it("marks an ordered placement; an unordered one, one without the key, or a leftovers entry shows nothing", async () => {
    stubBackend({
      slots: [
        slot(TODAY, "ebed", [place(1, { ordered: true }), place(2), leftover(3, { ordered: true })]),
        slot("2030-03-07", "vacsora", [{ leftover: false, dish: 1, servings: null, cook: null }]),
      ],
    });
    renderPlan();
    await loaded();
    const ebed = row(MA, "Ebéd");
    await within(ebed).findByText("Paprikás csirke");
    const c = chip(ebed, "Paprikás csirke");
    expect(marker(c)).not.toBeNull();
    expect(marker(c)!.textContent).toBe(MARKER);
    expect(marker(c)!.tagName).toBe("SPAN"); // not a <small>: the note stays the chip's only <small>
    expect(marker(c)!.querySelector('[aria-hidden="true"]')!.textContent).toBe("✓");
    expect(c.firstElementChild!.textContent).toBe("Paprikás csirke");
    expect(c).toHaveAccessibleName(/^Paprikás csirke\s*megrendelve$/);

    const plain = chip(ebed, "Lecsó");
    expect(marker(plain)).toBeNull();
    expect(plain.textContent).toBe("Lecsó");
    expect(ebed.querySelector('[data-kind="leftover"]')!.querySelector("[data-ordered]")).toBeNull();
    expect(ebed.querySelector('[data-kind="leftover"]')!.textContent).toBe("Maradék: Rizs");

    const noKey = chip(row(HOLNAP, "Vacsora"), "Paprikás csirke");
    expect(marker(noKey)).toBeNull();
    expect(noKey.textContent).toBe("Paprikás csirke");
  });

  it("sits after the servings and cook note and before the override marker; each part stays on one line", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1, { servings: 6, cook: "p_anna", ingredients: OV, ordered: true })])] });
    renderPlan();
    await loaded();
    const c = chip(row(MA, "Ebéd"), "Paprikás csirke");
    await vi.waitFor(() => expect(marker(c)).not.toBeNull());
    expect([...c.children].map((e) => e.textContent)).toEqual(["Paprikás csirke", "6 adag · Anna", MARKER, OV_MARKER]);
    expect(c.lastElementChild).toBe(c.querySelector("[data-override]")); // M2 feature 11: the override marker stays last
    expect(marker(c)).toHaveClass("whitespace-nowrap");
    expect(marker(c)).toHaveClass("text-xs");
    expect(c).toHaveClass("flex-wrap");
    expect(c).toHaveAccessibleName(/^Paprikás csirke.*6 adag · Anna.*megrendelve.*módosított hozzávalók$/);
  });

  it("shows on past days too, with the panel status", async () => {
    stubBackend({ slots: [slot("2030-03-05", "vacsora", [place(2, { ordered: true })])] });
    renderPlan("/?tol=2030-03-04&ig=2030-03-08");
    await loaded();
    const r = row(TEGNAP, "Vacsora");
    await within(r).findByText("Lecsó");
    expect(marker(chip(r, "Lecsó"))!.textContent).toBe(MARKER);
    const dlg = await openPanel(TEGNAP, "Vacsora", "Lecsó");
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: CLEAR })).toBeEnabled();
  });
});

describe("PlanPage: ordered status in the dish panel", () => {
  it("says it was ordered, what clears it, and offers the clear button, above the servings; nothing for an unordered placement", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), place(2)])] });
    renderPlan();
    await loaded();
    let dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const status = within(dlg).getByText(STATUS);
    expect(within(dlg).getByText(HINT)).toBeInTheDocument();
    const clear = within(dlg).getByRole("button", { name: CLEAR });
    expect(clear).toHaveClass("min-h-10");
    expect(clear).toBeEnabled();
    const servings = within(dlg).getByRole("group", { name: "Adag" });
    expect(status.compareDocumentPosition(servings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(clear.compareDocumentPosition(servings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await close(dlg);

    dlg = await openPanel(MA, "Ebéd", "Lecsó");
    expect(within(dlg).queryByText(STATUS)).toBeNull();
    expect(within(dlg).queryByText(HINT)).toBeNull();
    expect(within(dlg).queryByRole("button", { name: CLEAR })).toBeNull();
    expect(puts).toHaveLength(0);
  });

  it("a leftovers panel never shows it", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [leftover(1, { ordered: true })])] });
    renderPlan();
    await loaded();
    const r = row(MA, "Ebéd");
    await userEvent.click(await within(r).findByText("Maradék: Paprikás csirke"));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).queryByText(STATUS)).toBeNull();
    expect(within(dlg).queryByRole("button", { name: CLEAR })).toBeNull();
  });
});

describe("PlanPage: clearing the ordered marker", () => {
  it("sends ordered: false for that dish only, keeps the rest of the slot, and the marker and status go at once (no confirmation)", async () => {
    stubBackend({
      team: TWO,
      slots: [slot(TODAY, "ebed", [place(1, { servings: 6, cook: "p_anna", ingredients: OV, ordered: true }), place(2, { ordered: true }), leftover(3)])],
    });
    const view = renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(dlg).getByRole("button", { name: CLEAR }));
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toBe(`/api/plan/${TODAY}/ebed`);
    expect(puts[0].body).toEqual({
      not_cooking: false,
      entries: [place(1, { servings: 6, cook: "p_anna", ingredients: OV, ordered: false }), place(2, { ordered: true }), leftover(3)],
    });
    await vi.waitFor(() => expect(within(dlg).queryByText(STATUS)).toBeNull());
    expect(screen.getByRole("dialog")).toBe(dlg); // the panel stays open
    expect(within(dlg).queryByRole("button", { name: CLEAR })).toBeNull();
    const ebed = row(MA, "Ebéd");
    expect(marker(chip(ebed, "Paprikás csirke"))).toBeNull();
    expect(chip(ebed, "Paprikás csirke").querySelector("[data-override]")).not.toBeNull(); // the override is kept
    expect(marker(chip(ebed, "Lecsó"))).not.toBeNull();

    view.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).not.toBeNull();
  });

  it("while it saves the button and the chip are disabled and a second click sends nothing", async () => {
    stubBackend({ holdPut: true, slots: [slot(TODAY, "ebed", [place(1, { ordered: true })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    const clear = within(dlg).getByRole("button", { name: CLEAR });
    await userEvent.click(clear);
    expect(clear).toBeDisabled();
    expect(chip(row(MA, "Ebéd"), "Paprikás csirke")).toBeDisabled();
    await userEvent.click(clear);
    expect(puts).toHaveLength(1);
    await act(async () => release());
    await vi.waitFor(() => expect(within(dlg).queryByRole("button", { name: CLEAR })).toBeNull());
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
  });

  it("a failed save shows the page alert and keeps the marker, the status and the button", async () => {
    stubBackend({ putStatus: 500, slots: [slot(TODAY, "ebed", [place(1, { ordered: true })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(dlg).getByRole("button", { name: CLEAR }));
    expect(await screen.findByRole("alert")).toHaveTextContent(SAVE_ERROR);
    await vi.waitFor(() => expect(within(dlg).getByRole("button", { name: CLEAR })).toBeEnabled());
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
  });
});

describe("PlanPage: other saves in the slot keep the ordered flags", () => {
  it("changing the cook sends every flag back and the markers stay", async () => {
    stubBackend({ team: TWO, slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), place(2, { ordered: true })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    await userEvent.click(within(within(dlg).getByRole("group", { name: "Ki főzi?" })).getByRole("button", { name: "Anna" }));
    expect(lastPut().body.entries).toEqual([place(1, { cook: "p_anna", ordered: true }), place(2, { ordered: true })]);
    await settle();
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).not.toBeNull();
  });

  it("adding a dish keeps the others' flags and the new one is not ordered", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true })])] });
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Paprikás csirke");
    await userEvent.click(within(row(MA, "Ebéd")).getByRole("button", { name: /: étel hozzáadása$/ }));
    const dlg = screen.getByRole("dialog");
    await userEvent.click(within(dlg).getByRole("group", { name: "Összes étel" }).querySelector('[data-result="3"]') as HTMLElement);
    expect(lastPut().body.entries).toEqual([place(1, { ordered: true }), { leftover: false, dish: 3, servings: null, cook: null }]);
    await within(row(MA, "Ebéd")).findByText("Rizs");
    await settle();
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Rizs"))).toBeNull();
  });

  it("removing another dish keeps the remaining flag", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), place(2)])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Lecsó");
    await userEvent.click(within(dlg).getByRole("button", { name: "Eltávolítás innen" }));
    expect(lastPut().body.entries).toEqual([place(1, { ordered: true })]);
    await vi.waitFor(() => expect(within(row(MA, "Ebéd")).queryByText("Lecsó")).toBeNull());
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).not.toBeNull();
  });

  it("changing the servings of an ordered placement: the client sends the flag, the server clears it, and the marker goes", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ordered: true }), place(2, { ordered: true })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    await userEvent.click(more(dlg));
    expect(lastPut().body.entries).toEqual([place(1, { servings: 5, ordered: true }), place(2, { ordered: true })]);
    await vi.waitFor(() => expect(within(dlg).queryByText(STATUS)).toBeNull());
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
    expect(marker(chip(row(MA, "Ebéd"), "Lecsó"))).not.toBeNull();
  });

  it("resetting the override of an ordered placement clears it the same way", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1, { ingredients: OV, ordered: true })])] });
    renderPlan();
    await loaded();
    const dlg = await openPanel(MA, "Ebéd", "Paprikás csirke");
    expect(within(dlg).getByText(STATUS)).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: RESET }));
    await userEvent.click(within(dlg).getByRole("button", { name: YES }));
    expect(lastPut().body.entries).toEqual([place(1, { ingredients: null, ordered: true })]);
    await vi.waitFor(() => expect(within(dlg).queryByText(STATUS)).toBeNull());
    expect(marker(chip(row(MA, "Ebéd"), "Paprikás csirke"))).toBeNull();
  });
});
