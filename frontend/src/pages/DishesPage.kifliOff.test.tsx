// Spec: docs/milestones/04-kifli-switch/02-navigation-and-dish-list-without-kifli.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppNav } from "../components/AppNav";
import { KifliSwitchContext } from "../lib/kifliSwitch";
import { DishesPage } from "./DishesPage";

let urls: string[];

beforeEach(() => {
  urls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      const body = url.endsWith("/kifli/status")
        ? { connected: true }
        : [{ id: 1, title: "Tzatziki", servings: 4, ingredient_count: 2, updated_at: "2026-11-15T00:00:00Z", meals: [], side: "none" }];
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderWith(on: boolean) {
  render(
    <KifliSwitchContext.Provider value={on}>
      <MemoryRouter initialEntries={["/etelek"]}>
        <AppNav today="2030-03-06" />
        <DishesPage />
      </MemoryRouter>
    </KifliSwitchContext.Provider>,
  );
}

describe("DishesPage and AppNav read the switch from context", () => {
  it("off: no Bevásárlás anywhere, no badge, no status request, and the list works", async () => {
    renderWith(false);
    expect(screen.getByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Új étel" })).toHaveAttribute("href", "/etelek/uj");
    expect(await screen.findByText("4 adag · 2 hozzávaló")).toBeInTheDocument();
    await act(async () => {});
    const menu = screen.getByRole("navigation", { name: "Fő menü" });
    expect(within(menu).getAllByRole("link").map((a) => a.textContent)).toEqual(["Terv", "Ételek"]);
    expect(screen.queryByRole("link", { name: "Bevásárlás" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/kifli/i);
    expect(urls.filter((u) => u.includes("/kifli/"))).toEqual([]);
  });

  it("on: the Bevásárlás entry, button and badge show as before", async () => {
    renderWith(true);
    expect(await screen.findByText("Kifli csatlakoztatva")).toBeInTheDocument();
    const menu = screen.getByRole("navigation", { name: "Fő menü" });
    expect(within(menu).getAllByRole("link").map((a) => a.textContent)).toEqual(["Terv", "Ételek", "Bevásárlás"]);
    const links = screen.getAllByRole("link", { name: "Bevásárlás" });
    expect(links).toHaveLength(2);
    expect(links.filter((a) => !menu.contains(a)).map((a) => a.getAttribute("href"))).toEqual(["/bevasarlas"]);
    expect(urls.filter((u) => u === "/api/kifli/status")).toHaveLength(1);
  });
});
