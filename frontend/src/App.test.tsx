import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "./App";

const DISH = {
  id: 5,
  title: "Gulyásleves",
  servings: 4,
  steps: [],
  notes: "",
  ingredients: [],
  meals: [],
  side: "none",
  updated_at: "2026-12-01T00:00:00Z",
};
const SUMMARY = { id: 5, title: "Gulyásleves", servings: 4, ingredient_count: 0, updated_at: "2026-12-01T00:00:00Z", meals: [], side: "none" };

let calls: { method: string; url: string }[];

function json(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (url === "/api/kifli/status") return json({ connected: false });
      if (url === "/api/recipes" && method === "GET") return json([SUMMARY]);
      if (url === "/api/recipes/5" && method === "GET") return json(DISH);
      if (url === "/api/recipes/5" && method === "PUT") return json(DISH);
      if (url === "/api/recipes/5" && method === "DELETE") return json(null, 204);
      if (url === "/api/shopping/range/plan" && method === "POST")
        return json({ lines: [], home_items: [], total_cost: 0, dishes_without_ingredients: [], skipped_ordered: [] });
      return json({ detail: "not_found" }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function nav() {
  return screen.getByRole("navigation", { name: "Fő menü" });
}

describe("app shell", () => {
  it("shows the plan placeholder at / with the navigation, plan link current", () => {
    renderAt("/");
    expect(screen.getByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    const terv = within(nav()).getByRole("link", { name: "Terv" });
    const etelek = within(nav()).getByRole("link", { name: "Ételek" });
    expect(terv).toHaveAttribute("href", "/");
    expect(etelek).toHaveAttribute("href", "/etelek");
    expect(terv).toHaveAttribute("aria-current", "page");
    expect(etelek).not.toHaveAttribute("aria-current");
  });

  it("has exactly the three navigation links, always rendered (no menu button)", () => {
    renderAt("/");
    expect(within(nav()).getAllByRole("link").map((a) => a.textContent)).toEqual(["Terv", "Ételek", "Bevásárlás"]);
    expect(within(nav()).queryByRole("button")).toBeNull();
  });

  it("opens the dish list from the navigation on its own route", async () => {
    renderAt("/");
    await userEvent.click(within(nav()).getByRole("link", { name: "Ételek" }));
    expect(screen.getByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(await screen.findByText("Gulyásleves")).toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: "Ételek" })).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "Terv" })).not.toHaveAttribute("aria-current");
  });

  it("goes back to the plan from the navigation", async () => {
    renderAt("/etelek");
    await userEvent.click(within(nav()).getByRole("link", { name: "Terv" }));
    expect(screen.getByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
  });

  it("opens the new dish editor at /etelek/uj with Ételek current", () => {
    renderAt("/etelek/uj");
    expect(screen.getByRole("heading", { level: 1, name: "Új étel" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vissza az ételekhez" })).toHaveAttribute("href", "/etelek");
    expect(within(nav()).getByRole("link", { name: "Ételek" })).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "Terv" })).not.toHaveAttribute("aria-current");
  });

  it("asks for a name in Hungarian dish wording when saving a nameless dish", async () => {
    renderAt("/etelek/uj");
    expect(screen.getByRole("textbox", { name: "Név" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(screen.getByText("Adj nevet az ételnek.")).toBeInTheDocument();
  });

  it("opens an existing dish at /etelek/:id", async () => {
    renderAt("/etelek/5");
    expect(await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Név" })).toHaveValue("Gulyásleves");
    expect(calls).toContainEqual({ method: "GET", url: "/api/recipes/5" });
    expect(within(nav()).getByRole("link", { name: "Ételek" })).toHaveAttribute("aria-current", "page");
  });

  it("returns to the dish list after saving a dish", async () => {
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(calls).toContainEqual({ method: "PUT", url: "/api/recipes/5" });
  });

  it("returns to the dish list after deleting a dish", async () => {
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await userEvent.click(screen.getByRole("button", { name: "Törlés" }));
    await userEvent.click(screen.getByRole("button", { name: "Igen, törlöm" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(calls).toContainEqual({ method: "DELETE", url: "/api/recipes/5" });
  });

  // M3 feature 6 (docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md) replaced the hand-picked page.
  it("serves the range shopping page at /bevasarlas", async () => {
    renderAt("/bevasarlas?tol=2030-03-08&ig=2030-03-12");
    expect(screen.getByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vissza a tervhez" })).toHaveAttribute("href", "/?tol=2030-03-08&ig=2030-03-12");
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
    expect(calls).toContainEqual({ method: "POST", url: "/api/shopping/range/plan" });
    expect(within(nav()).getByRole("link", { name: "Bevásárlás" })).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "Terv" })).not.toHaveAttribute("aria-current");
    expect(within(nav()).getByRole("link", { name: "Ételek" })).not.toHaveAttribute("aria-current");
  });

  it.each(["/recipes", "/recipes/new", "/shopping", "/nincs-ilyen"])("redirects the unknown path %s to the plan", (path) => {
    renderAt(path);
    expect(screen.getByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
  });

  it.each(["/", "/etelek", "/etelek/uj", "/etelek/5", "/bevasarlas"])("shows no 'recept' text at %s", async (path) => {
    renderAt(path);
    // Let the page's data load before reading the text.
    if (path === "/etelek") await screen.findByText("Gulyásleves");
    if (path === "/bevasarlas") await screen.findByText("Ezekre a napokra nincs mit venni.");
    if (path === "/etelek/5") await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    expect(document.body.textContent).not.toMatch(/recept/i);
  });
});
