// Spec: docs/milestones/01-meal-planner/09-dish-picker-add-and-remove.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
const TEAM = [{ id: "me", name: "Én" }];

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
let calls: string[];
let puts: { url: string; body: unknown }[];

function stubBackend(opts: { slots?: Slot[]; putFails?: boolean; planFailsOnce?: boolean; dishes?: typeof DISHES } = {}) {
  store = new Map((opts.slots ?? []).map((s) => [`${s.date}|${s.meal}`, s]));
  calls = [];
  puts = [];
  let planFails = !!opts.planFailsOnce;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(TEAM);
        if (url === "/api/recipes") return json(opts.dishes ?? DISHES);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) {
          if (planFails) {
            planFails = false;
            return json({ detail: "boom" }, 500);
          }
          return json([...store.values()].filter((s) => s.date >= m[1] && s.date <= m[2]));
        }
        return json({ detail: "not_found" }, 404);
      }
      const p = url.match(/^\/api\/plan\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/);
      if (method === "PUT" && p) {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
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
async function openPicker(cardName: string, meal: string) {
  await userEvent.click(within(row(cardName, meal)).getByRole("button", { name: /: étel hozzáadása$/ }));
  return screen.getByRole("dialog");
}
const suggestions = (dlg: HTMLElement) => within(dlg).getByRole("group", { name: "Javaslatok" });
const results = (dlg: HTMLElement) => within(dlg).getByRole("group", { name: "Összes étel" });
const suggestedIds = (dlg: HTMLElement) =>
  [...suggestions(dlg).querySelectorAll("[data-suggestion]")].map((b) => Number(b.getAttribute("data-suggestion")));
const resultButton = (dlg: HTMLElement, id: number) => results(dlg).querySelector(`[data-result="${id}"]`) as HTMLButtonElement;

describe("PlanPage picker: opening", () => {
  // Rewritten by feature 11 (docs/milestones/01-meal-planner/11-not-cooking.md): a not-cooking row has its add button too.
  it("every row of every day has an add button named after the meal and date, a not-cooking row too", async () => {
    stubBackend({ slots: [slot(TODAY, "vacsora", [], true)] });
    renderPlan();
    await loaded();
    expect(within(row(MA, "Ebéd")).getByRole("button", { name: "Ebéd, márc. 6.: étel hozzáadása" })).toBeInTheDocument();
    expect(within(row(HOLNAP, "Reggeli")).getByRole("button", { name: "Reggeli, márc. 7.: étel hozzáadása" })).toBeInTheDocument();
    expect(within(row(MA, "Vacsora")).getByRole("button", { name: "Vacsora, márc. 6.: étel hozzáadása" })).toBeInTheDocument();
    expect(within(screen.getByTestId("plan-days")).getAllByRole("button", { name: /étel hozzáadása$/ })).toHaveLength(25);
  });

  it("opens a dialog titled with the day and meal, with search, and closes it with Bezárás or Escape without saving", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    expect(dlg).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("dialog", { name: MA_EBED })).toBe(dlg);
    expect(within(dlg).getByRole("searchbox", { name: "Étel keresése" })).toHaveAttribute(
      "placeholder",
      "Keresés a mentett ételek között…",
    );
    await userEvent.click(within(dlg).getByRole("button", { name: "Bezárás" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await openPicker(MA, "Ebéd");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toHaveLength(0);
  });

  it("is a bottom sheet on a phone and a centred modal from sm up", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    expect(dlg.className).toContain("w-full");
    expect(dlg.className).toContain("rounded-t-2xl");
    expect(dlg.className).toContain("sm:max-w-md");
    expect(dlg.className).toContain("sm:rounded-2xl");
  });
});

describe("PlanPage picker: suggestions and shuffle", () => {
  it("loads 60 days of history around the slot and ranks never-used, then longest ago, with reasons", async () => {
    stubBackend({
      slots: [
        slot("2030-03-05", "vacsora", [place(1)]), // Gulyásleves yesterday
        slot("2030-02-24", "ebed", [place(2)]), // Lecsó ten days ago
      ],
    });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    expect(within(dlg).getByText("Javaslat · rég nem volt")).toBeInTheDocument();
    await within(suggestions(dlg)).findByText("10 napja volt");
    expect(calls).toContain("GET /api/plan?start=2030-01-05&end=2030-05-05");
    // Ebéd suits 1, 2, 4, 6 (not sides, not 5 or 7); never used first, by title.
    expect(suggestedIds(dlg)).toEqual([4, 6, 2]);
    const porkolt = suggestions(dlg).querySelector('[data-suggestion="4"]') as HTMLElement;
    expect(within(porkolt).getByText("Pörkölt")).toBeInTheDocument();
    expect(within(porkolt).getByText("még nem volt")).toBeInTheDocument();
  });

  it("the shuffle button shows the next suggestions and wraps around", async () => {
    stubBackend({ slots: [slot("2030-03-05", "vacsora", [place(1)]), slot("2030-02-24", "ebed", [place(2)])] });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await within(suggestions(dlg)).findByText("10 napja volt");
    const shuffle = within(dlg).getByRole("button", { name: "Keverés" });
    await userEvent.click(shuffle);
    expect(suggestedIds(dlg)).toEqual([1]);
    expect(within(suggestions(dlg)).getByText("1 napja volt")).toBeInTheDocument();
    await userEvent.click(shuffle);
    expect(suggestedIds(dlg)).toEqual([4, 6, 2]);
  });

  it("has no shuffle button when every suggestion fits on one page", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Tízórai");
    // Tízórai suits 1, 2 and 6 only: one page.
    await within(suggestions(dlg)).findAllByText("még nem volt");
    expect(suggestedIds(dlg)).toEqual([1, 2, 6]);
    expect(within(dlg).queryByRole("button", { name: "Keverés" })).toBeNull();
  });

  it("switches to sides once the slot holds a dish that needs one", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(4)])] });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await within(suggestions(dlg)).findByText("még nem volt");
    expect(suggestedIds(dlg)).toEqual([3]);
    expect(within(dlg).queryByRole("button", { name: "Keverés" })).toBeNull();
  });

  it("adds a suggested dish as a placement and saves the slot", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await within(suggestions(dlg)).findAllByText("még nem volt");
    await userEvent.click(suggestions(dlg).querySelector('[data-suggestion="4"]') as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([
      { url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(4)] } },
    ]);
    expect(await within(row(MA, "Ebéd")).findByText("Pörkölt")).toBeInTheDocument();
    expect(within(card(MA)).getByText("1/5")).toBeInTheDocument();
  });
});

describe("PlanPage picker: search", () => {
  it("lists every dish, fitting ones first under headings, and hides suggestions while typing", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    const list = results(dlg);
    expect(within(list).getByText("Ide illik")).toBeInTheDocument();
    expect(within(list).getByText("Minden más")).toBeInTheDocument();
    const ids = () => [...results(dlg).querySelectorAll("[data-result]")].map((b) => Number(b.getAttribute("data-result")));
    expect(ids()).toEqual([1, 2, 4, 6, 3, 5, 7]);

    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Étel keresése" }), "TOJAS");
    expect(within(dlg).queryByRole("group", { name: "Javaslatok" })).toBeNull();
    expect(ids()).toEqual([7]);
    // Only one group: no headings.
    expect(within(results(dlg)).queryByText("Ide illik")).toBeNull();
    expect(within(results(dlg)).queryByText("Minden más")).toBeNull();

    await userEvent.clear(within(dlg).getByRole("searchbox", { name: "Étel keresése" }));
    expect(within(dlg).getByRole("group", { name: "Javaslatok" })).toBeInTheDocument();
  });

  it("finds a side that isn't suggested and adds it", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await within(suggestions(dlg)).findAllByText("még nem volt");
    expect(suggestedIds(dlg)).not.toContain(3);
    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Étel keresése" }), "riz");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Rizs" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(3)] } }]);
    expect(await within(row(MA, "Ebéd")).findByText("Rizs")).toBeInTheDocument();
  });

  it("Enter adds the first match", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    const dlg = await openPicker(HOLNAP, "Vacsora");
    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Étel keresése" }), "le{Enter}");
    // "le" matches Gulyásleves and Lecsó; Gulyásleves comes first.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([{ url: "/api/plan/2030-03-07/vacsora", body: { not_cooking: false, entries: [place(1)] } }]);
  });

  it("says so when there are no saved dishes and the search is empty", async () => {
    // Feature 10 replaced "no match" for a typed name with the "new dish" offer (PlanPage.newDish.test.tsx).
    stubBackend({ dishes: [] });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    expect(within(dlg).getByText("Nincs ilyen mentett étel.")).toBeInTheDocument();
    expect(within(dlg).queryByRole("button", { name: /^Új étel: / })).toBeNull();
    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Étel keresése" }), "{Enter}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(puts).toHaveLength(0);
  });

  it("shows dishes already in the slot as disabled", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(2), leftover(1)])] });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    expect(resultButton(dlg, 2)).toBeDisabled();
    expect(resultButton(dlg, 2).textContent).toContain("✓");
    // A leftovers entry of a dish doesn't block placing it fresh.
    expect(resultButton(dlg, 1)).toBeEnabled();
    expect(resultButton(dlg, 6)).toBeEnabled();
  });
});

describe("PlanPage picker: adding", () => {
  it("adds two dishes to one slot, and both are there after a reload", async () => {
    stubBackend();
    const first = renderPlan();
    await loaded();
    let dlg = await openPicker(MA, "Ebéd");
    await within(suggestions(dlg)).findAllByText("még nem volt");
    await userEvent.click(suggestions(dlg).querySelector('[data-suggestion="4"]') as HTMLElement);
    await within(row(MA, "Ebéd")).findByText("Pörkölt");

    dlg = await openPicker(MA, "Ebéd");
    await userEvent.type(within(dlg).getByRole("searchbox", { name: "Étel keresése" }), "lecs");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Lecsó" }));
    await within(row(MA, "Ebéd")).findByText("Lecsó");
    expect(puts[1]).toEqual({
      url: "/api/plan/2030-03-06/ebed",
      body: { not_cooking: false, entries: [place(4), place(2)] },
    });
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Pörkölt", "Lecsó"]);

    first.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Lecsó");
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Pörkölt", "Lecsó"]);
  });

  it("keeps existing overrides and leftovers when adding", async () => {
    stubBackend({ slots: [slot("2030-03-07", "ebed", [leftover(1), place(2, { servings: 6 })])] });
    renderPlan();
    await loaded();
    const dlg = await openPicker(HOLNAP, "Ebéd");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Rakott krumpli" }));
    expect(puts).toEqual([
      {
        url: "/api/plan/2030-03-07/ebed",
        body: { not_cooking: false, entries: [leftover(1), place(2, { servings: 6 }), place(6)] },
      },
    ]);
    const r = row(HOLNAP, "Ebéd");
    await within(r).findByText("Rakott krumpli");
    expect(within(r).getByText("Maradék: Gulyásleves")).toBeInTheDocument();
    expect(within(r).getByText("6 adag")).toBeInTheDocument();
  });

  it("works on a past day", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    fireEvent.change(screen.getByLabelText("Első nap"), { target: { value: "2030-03-04" } });
    const dlg = await openPicker("hétfő, márc. 4.", "Reggeli");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Tükörtojás" }));
    expect(puts).toEqual([{ url: "/api/plan/2030-03-04/reggeli", body: { not_cooking: false, entries: [place(7)] } }]);
    expect(await within(row("hétfő, márc. 4.", "Reggeli")).findByText("Tükörtojás")).toBeInTheDocument();
  });

  it("shows an error and leaves the slot unchanged when saving fails", async () => {
    stubBackend({ putFails: true });
    renderPlan();
    await loaded();
    const dlg = await openPicker(MA, "Ebéd");
    await userEvent.click(within(results(dlg)).getByRole("button", { name: "Lecsó" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A változást nem sikerült menteni.");
    expect(within(row(MA, "Ebéd")).queryByText("Lecsó")).toBeNull();
  });
});

describe("PlanPage dish panel: remove", () => {
  it("opens from a placement chip, links to the editor and removes the dish from the slot and the saved plan", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1), place(2, { servings: 6 }), leftover(null)])] });
    const first = renderPlan();
    await loaded();
    const r = row(MA, "Ebéd");
    const chip = (await within(r).findByText("Lecsó")).closest("[data-kind]") as HTMLElement;
    expect(chip.tagName).toBe("BUTTON");
    await userEvent.click(chip);
    const dlg = screen.getByRole("dialog", { name: MA_EBED });
    expect(within(dlg).getByRole("heading", { name: "Lecsó" })).toBeInTheDocument();
    expect(within(dlg).getByRole("link", { name: "Étel szerkesztése" })).toHaveAttribute("href", "/etelek/2");

    await userEvent.click(within(dlg).getByRole("button", { name: "Eltávolítás innen" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toEqual([
      { url: "/api/plan/2030-03-06/ebed", body: { not_cooking: false, entries: [place(1), leftover(null)] } },
    ]);
    await vi.waitFor(() => expect(within(row(MA, "Ebéd")).queryByText("Lecsó")).toBeNull());
    expect(chipTitles(row(MA, "Ebéd"))).toEqual(["Gulyásleves"]);

    first.unmount();
    renderPlan();
    await loaded();
    await within(row(MA, "Ebéd")).findByText("Gulyásleves");
    expect(within(row(MA, "Ebéd")).queryByText("Lecsó")).toBeNull();
  });

  it("removing the last dish empties the row and lowers the counter", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1)])] });
    renderPlan();
    await loaded();
    expect(await within(card(MA)).findByText("1/5")).toBeInTheDocument();
    await userEvent.click(within(row(MA, "Ebéd")).getByText("Gulyásleves"));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Eltávolítás innen" }));
    expect(puts[0].body).toEqual({ not_cooking: false, entries: [] });
    expect(await within(card(MA)).findByText("0/5")).toBeInTheDocument();
    expect(within(row(MA, "Ebéd")).queryByText("Gulyásleves")).toBeNull();
  });

  // Rewritten by feature 12 (docs/milestones/01-meal-planner/12-leftovers.md): leftovers chips are buttons now,
  // opening their own panel (covered in PlanPage.leftovers.test.tsx).
  it("closes with Bezárás without saving; a leftovers chip does not open the dish panel", async () => {
    stubBackend({ slots: [slot(TODAY, "ebed", [place(1), leftover(2)])] });
    renderPlan();
    await loaded();
    const r = row(MA, "Ebéd");
    await within(r).findByText("Gulyásleves");
    await userEvent.click(within(r).getByText("Maradék: Lecsó"));
    expect(within(screen.getByRole("dialog")).queryByRole("link", { name: "Étel szerkesztése" })).toBeNull();
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Bezárás" }));
    await userEvent.click(within(r).getByText("Gulyásleves"));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Bezárás" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts).toHaveLength(0);
  });
});

describe("PlanPage: load error", () => {
  it("clears the load error when a later plan load succeeds", async () => {
    stubBackend({ planFailsOnce: true });
    renderPlan();
    expect(await screen.findByRole("alert")).toHaveTextContent("A tervet nem sikerült betölteni.");
    await userEvent.click(screen.getByRole("button", { name: "7 nap" }));
    await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(within(screen.getByTestId("plan-days")).getAllByRole("region")).toHaveLength(7);
  });
});
