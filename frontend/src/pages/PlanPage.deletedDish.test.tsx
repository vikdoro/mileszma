// Spec: docs/milestones/02-dishes-and-ingredients/08-deleting-a-dish-in-the-ui.md
// The plan as GET /api/plan returns it after a dish used only on past days was deleted
// (backend: docs/milestones/02-dishes-and-ingredients/03-deleting-a-dish-used-in-the-plan.md).
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { PlanPage } from "./PlanPage";

const TODAY = "2030-03-06"; // a Wednesday
const MONDAY = "hétfő, márc. 4.";
const TEGNAP = "Tegnap · kedd, márc. 5.";
const MA = "Ma · szerda, márc. 6.";

const MEALS = [
  { id: "reggeli", name: "Reggeli" },
  { id: "ebed", name: "Ebéd" },
  { id: "vacsora", name: "Vacsora" },
];

// Gulyásleves (id 1) has been deleted: it is no longer in the dish list.
const DISHES = [
  { id: 2, title: "Lecsó", servings: 4, ingredient_count: 0, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "none" },
  { id: 3, title: "Rizs", servings: 2, ingredient_count: 0, updated_at: "2030-01-01T00:00:00Z", meals: [], side: "is_side" },
];

interface Entry {
  leftover: boolean;
  dish: number | null;
  servings: number | null;
  cook: string | null;
}
const place = (dish: number): Entry => ({ leftover: false, dish, servings: null, cook: null });
const leftover = (dish: number | null): Entry => ({ leftover: true, dish, servings: null, cook: null });

// Before the deletion: 03-04 ebed [Gulyásleves, leftovers Gulyásleves, Lecsó], 03-04 vacsora [leftovers Gulyásleves],
// 03-05 ebed [Gulyásleves], today ebed [Lecsó]. After it, as the backend returns it:
const SLOTS = [
  { date: "2030-03-04", meal: "ebed", not_cooking: false, entries: [leftover(null), place(2)] },
  { date: "2030-03-04", meal: "vacsora", not_cooking: false, entries: [leftover(null)] },
  { date: TODAY, meal: "ebed", not_cooking: false, entries: [place(2)] },
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubBackend() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") return json({ detail: "unexpected" }, 405);
      if (url === "/api/settings/meals") return json(MEALS);
      if (url === "/api/settings/team") return json([{ id: "me", name: "Én" }]);
      if (url === "/api/recipes") return json(DISHES);
      const m = url.match(/^\/api\/plan\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2})$/);
      if (m) return json(SLOTS.filter((s) => s.date >= m[1] && s.date <= m[2]));
      return json({ detail: "not_found" }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderFromMonday() {
  render(
    <MemoryRouter>
      <PlanPage today={TODAY} />
    </MemoryRouter>,
  );
  await screen.findAllByRole("region");
  fireEvent.change(screen.getByLabelText("Első nap"), { target: { value: "2030-03-04" } });
  await within(row(MONDAY, "Ebéd")).findByText("Lecsó");
}

const days = () => screen.getByTestId("plan-days");
const row = (card: string, meal: string) => within(within(days()).getByRole("region", { name: card })).getByRole("group", { name: meal });
const dishChips = (r: HTMLElement) => [...r.querySelectorAll('[data-kind="dish"]')].map((c) => c.firstElementChild?.textContent ?? c.textContent);
const leftoverChips = (r: HTMLElement) => [...r.querySelectorAll('[data-kind="leftover"]')].map((c) => c.textContent);

describe("PlanPage after a dish used only in the past was deleted", () => {
  it("shows the past slots without the dish: dish-less leftovers and the other dishes stay", async () => {
    stubBackend();
    await renderFromMonday();
    expect(dishChips(row(MONDAY, "Ebéd"))).toEqual(["Lecsó"]);
    expect(leftoverChips(row(MONDAY, "Ebéd"))).toEqual(["Maradék"]);
    expect(dishChips(row(MONDAY, "Vacsora"))).toEqual([]);
    expect(leftoverChips(row(MONDAY, "Vacsora"))).toEqual(["Maradék"]);
    expect(dishChips(row(MA, "Ebéd"))).toEqual(["Lecsó"]);
    expect(within(days()).queryByText(/Gulyásleves/)).toBeNull();
    expect(within(days()).queryByText(/Ismeretlen étel/)).toBeNull();
  });

  it("shows a past day whose only slot lost its dish as empty rows that can still be planned", async () => {
    stubBackend();
    await renderFromMonday();
    for (const meal of ["Reggeli", "Ebéd", "Vacsora"]) {
      const r = row(TEGNAP, meal);
      expect(dishChips(r)).toEqual([]);
      expect(leftoverChips(r)).toEqual([]);
      expect(within(r).getByRole("button", { name: /: étel hozzáadása$/ })).toBeEnabled();
    }
  });

  it("opens a past dish-less leftovers entry as plain Maradék", async () => {
    stubBackend();
    await renderFromMonday();
    await userEvent.click(within(row(MONDAY, "Vacsora")).getByText("Maradék"));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByRole("heading", { name: "Maradék" })).toBeInTheDocument();
  });
});
