import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RecipesPage } from "./RecipesPage";

function stubApi(recipes: unknown[], connected: boolean) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.endsWith("/kifli/status") ? { connected } : recipes;
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
}

function renderPage() {
  render(
    <MemoryRouter>
      <RecipesPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RecipesPage", () => {
  it("shows Hungarian heading, actions and recipe rows", async () => {
    stubApi([{ id: 1, title: "Tzatziki", servings: 4, ingredient_count: 2, updated_at: "2026-11-15T00:00:00Z" }], true);
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Receptek" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Új recept" })).toHaveAttribute("href", "/recipes/new");
    expect(screen.getByRole("link", { name: "Bevásárlás" })).toHaveAttribute("href", "/shopping");
    expect(await screen.findByText("4 adag · 2 hozzávaló")).toBeInTheDocument();
    expect(await screen.findByText("Kifli csatlakoztatva")).toBeInTheDocument();
  });

  it("shows the empty state and the connect link", async () => {
    stubApi([], false);
    renderPage();
    expect(await screen.findByText("Még nincs recept.")).toBeInTheDocument();
    expect(await screen.findByText(/Kifli nincs csatlakoztatva/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Csatlakozás" })).toHaveAttribute("href", "/api/kifli/login");
  });
});
