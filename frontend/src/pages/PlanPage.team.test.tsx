// Spec: docs/milestones/01-meal-planner/15-team-setting-ui.md
// Also: docs/milestones/02-dishes-and-ingredients/01-settings-sheet-fixes.md (saves that end after the sheet was closed)
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday; the default range is 03-06 … 03-10
const MA = "Ma · szerda, márc. 6.";

interface Item {
  id: string;
  name: string;
}
const MEALS: Item[] = [
  { id: "reggeli", name: "Reggeli" },
  { id: "tizorai", name: "Tízórai" },
  { id: "ebed", name: "Ebéd" },
  { id: "uzsonna", name: "Uzsonna" },
  { id: "vacsora", name: "Vacsora" },
];
const ME: Item = { id: "me", name: "Én" };
const ANNA: Item = { id: "p_anna", name: "Anna" };
const DISHES = [{ id: 1, title: "Gulyásleves", servings: 4, ingredient_count: 0, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none" }];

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
const placed = (date: string, meal: string, cook: string | null = null): Slot => ({
  date,
  meal,
  not_cooking: false,
  entries: [{ leftover: false, dish: 1, servings: null, cook }],
});
const notCooking = (date: string, meal: string): Slot => ({ date, meal, not_cooking: true, entries: [] });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// An in-memory backend for the team setting (feature 1 + 4 rules): PUT replaces the list, assigns p_<n> ids
// to new people, answers 422 for an empty team and 409 cook_in_use when a removed person cooks a placement
// on TODAY or later.
let team: Item[];
let slots: Slot[];
let teamPuts: unknown[];
let nextId: number;
let release: () => void;

function stubBackend(opts: { team?: Item[]; slots?: Slot[]; putFails?: boolean; hold?: boolean } = {}) {
  team = (opts.team ?? [ME]).map((m) => ({ ...m }));
  slots = opts.slots ?? [];
  teamPuts = [];
  nextId = 1;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (url === "/api/settings/meals") return json(MEALS);
        if (url === "/api/settings/team") return json(team);
        if (url === "/api/recipes") return json(DISHES);
        const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
        if (m) return json(slots.filter((s) => s.date >= m[1] && s.date <= m[2]));
        return json({ detail: "not_found" }, 404);
      }
      if (method === "PUT" && url === "/api/settings/team") {
        const body = JSON.parse(String(init?.body)) as { id: string | null; name: string }[];
        teamPuts.push(body);
        if (opts.hold) await gate;
        if (opts.putFails) return json({ detail: "boom" }, 500);
        if (body.length === 0) return json({ detail: [{ msg: "empty" }] }, 422);
        const kept = new Set(body.map((b) => b.id));
        const items = team
          .filter((p) => !kept.has(p.id))
          .map((p) => ({
            id: p.id,
            name: p.name,
            dates: [
              ...new Set(
                slots
                  .filter((s) => s.date >= TODAY && !s.not_cooking && s.entries.some((e) => !e.leftover && e.cook === p.id))
                  .map((s) => s.date),
              ),
            ].sort(),
          }))
          .filter((i) => i.dates.length > 0);
        if (items.length) return json({ detail: { code: "cook_in_use", items } }, 409);
        team = body.map((b) => ({ id: b.id ?? `p_${String(nextId++).padStart(8, "0")}`, name: b.name.trim() }));
        return json(team);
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
function chip(r: HTMLElement, title: string) {
  return within(r).getByText(title).closest('[data-kind="dish"]') as HTMLElement;
}
// The overrides shown on a chip ("" when none).
function note(r: HTMLElement, title: string) {
  return chip(r, title).querySelector("small")?.textContent ?? "";
}
async function openTeam(count: number) {
  await userEvent.click(screen.getByRole("button", { name: `Csapat (${count})` }));
  return screen.getByRole("dialog", { name: "Csapat" });
}
function names(dlg: HTMLElement) {
  return within(dlg)
    .getAllByRole("textbox")
    .map((i) => (i as HTMLInputElement).value);
}
function nameInput(dlg: HTMLElement, n: number) {
  return within(dlg).getByRole("textbox", { name: `Név (${n}.)` });
}
async function save(dlg: HTMLElement) {
  await userEvent.click(within(dlg).getByRole("button", { name: "Mentés" }));
}
async function closed() {
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
async function openPanel(cardName: string, meal: string, title: string) {
  await userEvent.click(chip(row(cardName, meal), title));
  return screen.getByRole("dialog");
}
const cookNames = (dlg: HTMLElement) =>
  within(within(dlg).getByRole("group", { name: "Ki főzi?" }))
    .getAllByRole("button")
    .map((b) => b.textContent);

const DESCRIPTION = "Kik főznek nálatok. Az első te vagy: ha mást nem választasz, minden ételt te főzöl. Fiók nem kell, elég egy név.";
const FIRST_NOTE = "Ez te vagy: alapból te főzöl.";
const IN_USE = "Nem mentettem: aki a tervben főz, azt nem lehet törölni.";
const MARK_TWO = "Nem kell főzni (házon kívül, maradék…)";

describe("PlanPage: team setting sheet", () => {
  it("opens from the header button with the team, marks the first person, and Mégse or Escape closes it without saving", async () => {
    stubBackend();
    renderPlan();
    await loaded();
    expect(screen.getByRole("button", { name: "Étkezések (5)" })).toBeInTheDocument();
    const dlg = await openTeam(1);
    expect(within(dlg).getByRole("heading", { name: "Csapat" })).toBeInTheDocument();
    expect(within(dlg).getByText(DESCRIPTION)).toBeInTheDocument();
    expect(names(dlg)).toEqual(["Én"]);
    expect(nameInput(dlg, 1)).toHaveAttribute("placeholder", "Új ember");
    expect(within(dlg).getByText(FIRST_NOTE)).toBeInTheDocument();
    // The only person can't be moved or removed.
    expect(within(dlg).getByRole("button", { name: "Feljebb: Én" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Lejjebb: Én" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Törlés: Én" })).toBeDisabled();

    await userEvent.clear(nameInput(dlg, 1));
    await userEvent.type(nameInput(dlg, 1), "Viktor");
    await userEvent.click(within(dlg).getByRole("button", { name: "Mégse" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    const again = await openTeam(1);
    expect(names(again)).toEqual(["Én"]); // the draft was dropped
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(teamPuts).toEqual([]);
  });

  it("adding a second person switches to Nem főzünk, shows the cook choice, and survives a reload", async () => {
    stubBackend({ slots: [placed(TODAY, "ebed"), notCooking(TODAY, "vacsora")] });
    const first = renderPlan();
    await loaded();
    expect(within(row(MA, "Vacsora")).getByText("Nem kell főzni")).toBeInTheDocument();

    const dlg = await openTeam(1);
    await userEvent.click(within(dlg).getByRole("button", { name: "+ Új ember" }));
    const added = nameInput(dlg, 2);
    expect(added).toHaveValue("");
    expect(added).toHaveFocus();
    await userEvent.type(added, " Anna ");
    await save(dlg);

    expect(teamPuts).toEqual([
      [
        { id: "me", name: "Én" },
        { id: null, name: "Anna" },
      ],
    ]);
    await closed();
    expect(screen.getByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
    expect(within(row(MA, "Vacsora")).getByText("Nem kell főzni")).toBeInTheDocument();

    const panel = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(cookNames(panel)).toEqual(["Én", "Anna"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(row(MA, "Reggeli")).getByRole("button", { name: /: étel hozzáadása$/ }));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: MARK_TWO })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    first.unmount();
    renderPlan();
    await loaded();
    expect(screen.getByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
    expect(within(row(MA, "Vacsora")).getByText("Nem kell főzni")).toBeInTheDocument();
  });

  it("renames and reorders: the new first person becomes the main user, and a reload keeps the order", async () => {
    stubBackend({ team: [ME, ANNA], slots: [placed(TODAY, "ebed", "p_anna")] });
    const first = renderPlan();
    await loaded();
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("Anna");

    const dlg = await openTeam(2);
    await userEvent.clear(nameInput(dlg, 2));
    await userEvent.type(nameInput(dlg, 2), "Anna néni");
    await userEvent.click(within(dlg).getByRole("button", { name: "Feljebb: Anna néni" }));
    expect(names(dlg)).toEqual(["Anna néni", "Én"]);
    expect(within(dlg).getByRole("button", { name: "Feljebb: Anna néni" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Lejjebb: Én" })).toBeDisabled();
    await save(dlg);

    expect(teamPuts).toEqual([
      [
        { id: "p_anna", name: "Anna néni" },
        { id: "me", name: "Én" },
      ],
    ]);
    await closed();
    // Anna néni is now the main user, so her placement shows no cook.
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("");
    const panel = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(cookNames(panel)).toEqual(["Anna néni", "Én"]);
    await userEvent.keyboard("{Escape}");

    first.unmount();
    renderPlan();
    await loaded();
    expect(names(await openTeam(2))).toEqual(["Anna néni", "Én"]);
  });

  it("removes a person who doesn't cook on an active day, and never removes the last one", async () => {
    stubBackend({ team: [ME, ANNA], slots: [placed("2030-03-01", "ebed", "p_anna"), placed(TODAY, "ebed"), notCooking(TODAY, "vacsora")] });
    renderPlan();
    await loaded();
    expect(within(row(MA, "Vacsora")).getByText("Nem kell főzni")).toBeInTheDocument();

    const dlg = await openTeam(2);
    await userEvent.click(within(dlg).getByRole("button", { name: "Törlés: Anna" }));
    expect(names(dlg)).toEqual(["Én"]);
    expect(within(dlg).getByRole("button", { name: "Törlés: Én" })).toBeDisabled();
    await save(dlg);

    expect(teamPuts).toEqual([[{ id: "me", name: "Én" }]]);
    await closed();
    expect(screen.getByRole("button", { name: "Csapat (1)" })).toBeInTheDocument();
    expect(within(row(MA, "Vacsora")).getByText("Nem kell főzni")).toBeInTheDocument();
    const panel = await openPanel(MA, "Ebéd", "Gulyásleves");
    expect(within(panel).queryByRole("group", { name: "Ki főzi?" })).toBeNull();
  });

  it("explains why a person who cooks on an active day can't be removed, puts them back, and saves nothing", async () => {
    stubBackend({
      team: [ME, ANNA],
      slots: [placed("2030-03-01", "ebed", "p_anna"), placed(TODAY, "ebed", "p_anna"), placed("2030-03-09", "vacsora", "p_anna")],
    });
    renderPlan();
    await loaded();
    const dlg = await openTeam(2);
    await userEvent.clear(nameInput(dlg, 1));
    await userEvent.type(nameInput(dlg, 1), "Én magam");
    await userEvent.click(within(dlg).getByRole("button", { name: "Törlés: Anna" }));
    await save(dlg);

    expect(await within(dlg).findByRole("alert")).toHaveTextContent(IN_USE);
    expect(screen.getByRole("dialog", { name: "Csapat" })).toBe(dlg);
    expect(names(dlg)).toEqual(["Én magam", "Anna"]);
    expect(within(dlg).getByText("Nem törölhető, mert ő főz: márc. 6., márc. 9.")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Mentés" })).toBeEnabled();
    // Nothing was saved.
    expect(screen.getByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
    expect(note(row(MA, "Ebéd"), "Gulyásleves")).toBe("Anna");

    await save(dlg);
    expect(teamPuts).toHaveLength(2);
    expect(teamPuts[1]).toEqual([
      { id: "me", name: "Én magam" },
      { id: "p_anna", name: "Anna" },
    ]);
    await closed();
    expect(screen.getByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
  });

  it("asks for a name before saving, and keeps the draft when saving fails", async () => {
    stubBackend({ putFails: true });
    renderPlan();
    await loaded();
    const dlg = await openTeam(1);
    await userEvent.click(within(dlg).getByRole("button", { name: "+ Új ember" }));
    await save(dlg);
    expect(within(dlg).getByRole("alert")).toHaveTextContent("Mindenkinek kell név.");
    expect(teamPuts).toEqual([]);

    await userEvent.type(nameInput(dlg, 2), "Anna");
    await save(dlg);
    expect(await within(dlg).findByText("A csapatot nem sikerült menteni.")).toBeInTheDocument();
    expect(within(dlg).getAllByRole("alert")).toHaveLength(1);
    expect(names(dlg)).toEqual(["Én", "Anna"]);
    expect(within(dlg).getByRole("button", { name: "Mentés" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Csapat (1)" })).toBeInTheDocument();
  });

  it("locks the rows while saving, can be closed mid-save, and still applies the result", async () => {
    stubBackend({ hold: true });
    renderPlan();
    await loaded();
    const dlg = await openTeam(1);
    await userEvent.click(within(dlg).getByRole("button", { name: "+ Új ember" }));
    await userEvent.type(nameInput(dlg, 2), "Anna");
    await save(dlg);

    expect(teamPuts).toHaveLength(1);
    const saving = within(dlg).getByRole("button", { name: "Mentés…" });
    expect(saving).toBeDisabled();
    for (const input of within(dlg).getAllByRole("textbox")) expect(input).toHaveAttribute("readonly");
    for (const b of within(dlg).getAllByRole("button", { name: /^(Feljebb|Lejjebb|Törlés): / })) expect(b).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "+ Új ember" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "Mégse" })).toBeEnabled();
    expect(within(dlg).getByRole("button", { name: "Bezárás" })).toBeEnabled();

    await userEvent.click(within(dlg).getByRole("button", { name: "Mégse" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Csapat (1)" })).toBeInTheDocument();

    release();
    expect(await screen.findByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a save that ends after the sheet was closed and reopened leaves the reopened sheet open, locked until then, then on the saved list", async () => {
    stubBackend({ hold: true });
    renderPlan();
    await loaded();
    const first = await openTeam(1);
    await userEvent.click(within(first).getByRole("button", { name: "+ Új ember" }));
    await userEvent.type(nameInput(first, 2), "Anna");
    await save(first);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    const again = await openTeam(1);
    expect(names(again)).toEqual(["Én"]);
    expect(within(again).getByRole("button", { name: "Mentés…" })).toBeDisabled();
    expect(within(again).getByRole("textbox")).toHaveAttribute("readonly");
    expect(within(again).getByRole("button", { name: "+ Új ember" })).toBeDisabled();
    expect(within(again).getByRole("button", { name: "Mégse" })).toBeEnabled();

    release();
    expect(await screen.findByRole("button", { name: "Csapat (2)" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Csapat" })).toBe(again);
    await vi.waitFor(() => expect(names(again)).toEqual(["Én", "Anna"]));
    expect(within(again).getByRole("button", { name: "Mentés" })).toBeEnabled();
    for (const input of within(again).getAllByRole("textbox")) expect(input).not.toHaveAttribute("readonly");
    expect(within(again).getByRole("button", { name: "Lejjebb: Én" })).toBeEnabled();
    expect(within(again).getByRole("button", { name: "+ Új ember" })).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(teamPuts).toHaveLength(1);
  });
});
