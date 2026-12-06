import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DishesPage } from "./DishesPage";

function stubApi(recipes: unknown[], connected: boolean) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.endsWith("/kifli/status") ? { connected } : recipes;
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
}

function renderPage() {
  render(
    <MemoryRouter>
      <DishesPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DishesPage", () => {
  it("shows the Hungarian heading, actions and dish rows on the /etelek paths", async () => {
    stubApi([{ id: 1, title: "Tzatziki", servings: 4, ingredient_count: 2, updated_at: "2026-11-15T00:00:00Z", meals: [], side: "none" }], true);
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Új étel" })).toHaveAttribute("href", "/etelek/uj");
    expect(screen.getByRole("link", { name: "Bevásárlás" })).toHaveAttribute("href", "/bevasarlas");
    expect(await screen.findByText("4 adag · 2 hozzávaló")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tzatziki/ })).toHaveAttribute("href", "/etelek/1");
    expect(await screen.findByText("Kifli csatlakoztatva")).toBeInTheDocument();
  });

  it("shows the empty state and the connect link", async () => {
    stubApi([], false);
    renderPage();
    expect(await screen.findByText("Még nincs étel.")).toBeInTheDocument();
    expect(await screen.findByText(/Kifli nincs csatlakoztatva/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Csatlakozás" })).toHaveAttribute("href", "/api/kifli/login");
    expect(document.body.textContent).not.toMatch(/recept/i);
  });
});
