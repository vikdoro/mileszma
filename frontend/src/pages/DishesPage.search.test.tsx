// Spec: docs/milestones/02-dishes-and-ingredients/07-dish-list-search-and-missing-ingredients.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { DishesPage } from "./DishesPage";

function dish(id: number, title: string, ingredient_count: number, servings = 4) {
  return { id, title, servings, ingredient_count, updated_at: "2026-11-15T00:00:00Z", meals: [], side: "none" };
}

// API order on purpose not alphabetical: the page must keep it.
const DISHES = [
  dish(1, "Gulyásleves", 8),
  dish(2, "Pörkölt", 0),
  dish(3, "Rántott sajt", 3, 2),
  dish(4, "Lencsefőzelék", 0),
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stubApi(recipes: Response | (() => Promise<Response>)) {
  const fetchMock = vi.fn((url: string) => {
    if (url.endsWith("/kifli/status")) return Promise.resolve(json({ connected: true }));
    if (url === "/api/recipes") return typeof recipes === "function" ? recipes() : Promise.resolve(recipes.clone());
    return Promise.resolve(json({ detail: "not_found" }, 404));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage() {
  render(
    <MemoryRouter>
      <DishesPage />
    </MemoryRouter>,
  );
}

const rows = () => within(screen.getByRole("list")).getAllByRole("link");
const TITLES = ["Gulyásleves", "Pörkölt", "Rántott sajt", "Lencsefőzelék"];
const titles = () => rows().map((a) => TITLES.find((t) => a.textContent?.includes(t)));
const search = () => screen.getByRole("searchbox", { name: "Étel keresése" });
const filter = () => screen.getByRole("checkbox", { name: "Csak hozzávaló nélküliek" });

async function loaded() {
  renderPage();
  await screen.findByRole("link", { name: /Gulyásleves/ });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DishesPage search and missing ingredients", () => {
  it("shows the search box, the filter and the count once the list has loaded, in API order", async () => {
    stubApi(json(DISHES));
    await loaded();
    expect(search()).toHaveAttribute("placeholder", "Keresés név szerint…");
    expect(search()).toHaveValue("");
    expect(filter()).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Keresés törlése" })).not.toBeInTheDocument();
    expect(screen.getByText("4 étel")).toBeInTheDocument();
    expect(titles()).toEqual(["Gulyásleves", "Pörkölt", "Rántott sajt", "Lencsefőzelék"]);
  });

  it("shows no controls, list or messages while the list is loading", async () => {
    let release!: (r: Response) => void;
    stubApi(() => new Promise<Response>((resolve) => (release = resolve)));
    renderPage();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Még nincs étel.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nincs ilyen nevű étel/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+ étel$/)).not.toBeInTheDocument();
    await act(async () => {
      release(json(DISHES));
    });
    expect(search()).toBeInTheDocument();
    expect(rows()).toHaveLength(4);
  });

  it("marks dishes without ingredients and keeps the meta of the others", async () => {
    stubApi(json(DISHES));
    await loaded();
    const porkolt = screen.getByRole("link", { name: /Pörkölt/ });
    expect(within(porkolt).getByText("nincs hozzávaló")).toBeInTheDocument();
    expect(porkolt.textContent).not.toMatch(/0 hozzávaló/);
    expect(within(porkolt).getByText(/4 adag/)).toBeInTheDocument();
    const gulyas = screen.getByRole("link", { name: /Gulyásleves/ });
    expect(within(gulyas).queryByText("nincs hozzávaló")).not.toBeInTheDocument();
    expect(within(gulyas).getByText("4 adag · 8 hozzávaló")).toBeInTheDocument();
    expect(screen.getByText("2 adag · 3 hozzávaló")).toBeInTheDocument();
    expect(screen.getAllByText("nincs hozzávaló")).toHaveLength(2);
  });

  it("narrows the list live, ignoring accents and case, and keeps the links", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "gulyas");
    expect(titles()).toEqual(["Gulyásleves"]);
    expect(screen.getByRole("link", { name: /Gulyásleves/ })).toHaveAttribute("href", "/etelek/1");
    expect(screen.getByText("1 / 4 étel")).toBeInTheDocument();
    await user.clear(search());
    await user.type(search(), "FŐZ");
    expect(titles()).toEqual(["Lencsefőzelék"]);
    await user.clear(search());
    await user.type(search(), "o");
    // Pörkölt (ö), Rántott sajt (o), Lencsefőzelék (ő); Gulyásleves has no o.
    expect(titles()).toEqual(["Pörkölt", "Rántott sajt", "Lencsefőzelék"]);
    expect(screen.getByText("3 / 4 étel")).toBeInTheDocument();
  });

  it("matches a part in the middle of the name and ignores surrounding spaces", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "  SAJT ");
    expect(titles()).toEqual(["Rántott sajt"]);
  });

  it("treats a blank query as no search", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "   ");
    expect(rows()).toHaveLength(4);
    expect(screen.getByText("4 étel")).toBeInTheDocument();
  });

  it("restores the full list when the text is deleted", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "pörk");
    expect(rows()).toHaveLength(1);
    await user.clear(search());
    expect(titles()).toEqual(["Gulyásleves", "Pörkölt", "Rántott sajt", "Lencsefőzelék"]);
    expect(screen.getByText("4 étel")).toBeInTheDocument();
  });

  it("clears the search with the clear button and puts focus back in the box", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "leves");
    const clear = screen.getByRole("button", { name: "Keresés törlése" });
    expect(clear).toHaveAttribute("type", "button");
    await user.click(clear);
    expect(search()).toHaveValue("");
    expect(search()).toHaveFocus();
    expect(rows()).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Keresés törlése" })).not.toBeInTheDocument();
  });

  it("shows the no-match message, not the empty-list one, when nothing matches", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "palacsinta");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText("Nincs ilyen nevű étel.")).toBeInTheDocument();
    expect(screen.queryByText("Még nincs étel.")).not.toBeInTheDocument();
    expect(screen.getByText("0 / 4 étel")).toBeInTheDocument();
    // the controls stay so the search can be changed
    expect(search()).toHaveValue("palacsinta");
    await user.click(screen.getByRole("button", { name: "Keresés törlése" }));
    expect(rows()).toHaveLength(4);
    expect(screen.queryByText("Nincs ilyen nevű étel.")).not.toBeInTheDocument();
  });

  it("lists only dishes without ingredients with the filter, and restores the list when it is turned off", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.click(filter());
    expect(filter()).toBeChecked();
    expect(titles()).toEqual(["Pörkölt", "Lencsefőzelék"]);
    expect(screen.getByText("2 / 4 étel")).toBeInTheDocument();
    await user.click(filter());
    expect(titles()).toEqual(["Gulyásleves", "Pörkölt", "Rántott sajt", "Lencsefőzelék"]);
    expect(screen.getByText("4 étel")).toBeInTheDocument();
  });

  it("can be toggled by clicking its label text", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.click(screen.getByText("Csak hozzávaló nélküliek"));
    expect(filter()).toBeChecked();
    expect(rows()).toHaveLength(2);
  });

  it("combines the search and the filter (both must match)", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "o");
    await user.click(filter());
    expect(titles()).toEqual(["Pörkölt", "Lencsefőzelék"]);
    await user.clear(search());
    await user.type(search(), "lencse");
    expect(titles()).toEqual(["Lencsefőzelék"]);
    expect(screen.getByText("1 / 4 étel")).toBeInTheDocument();
    await user.clear(search());
    await user.type(search(), "gulyás");
    expect(screen.getByText("Nincs ilyen nevű étel.")).toBeInTheDocument();
    expect(screen.getByText("0 / 4 étel")).toBeInTheDocument();
    await user.click(filter());
    expect(titles()).toEqual(["Gulyásleves"]);
  });

  it("says every dish has ingredients when the filter finds none", async () => {
    stubApi(json([dish(1, "Gulyásleves", 8), dish(3, "Rántott sajt", 3)]));
    await loaded();
    const user = userEvent.setup();
    expect(screen.queryByText("nincs hozzávaló")).not.toBeInTheDocument();
    await user.click(filter());
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText("Minden ételnek van hozzávalója.")).toBeInTheDocument();
    expect(screen.queryByText("Nincs ilyen nevű étel.")).not.toBeInTheDocument();
    expect(screen.queryByText("Még nincs étel.")).not.toBeInTheDocument();
    expect(screen.getByText("0 / 2 étel")).toBeInTheDocument();
  });

  it("shows only the empty-list message and no controls when there are no dishes", async () => {
    stubApi(json([]));
    renderPage();
    expect(await screen.findByText("Még nincs étel.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+ étel$/)).not.toBeInTheDocument();
  });

  it("shows the error and no controls when the list fails to load", async () => {
    stubApi(json({ detail: "boom" }, 500));
    renderPage();
    expect(await screen.findByText("A kérés nem sikerült (500).")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Még nincs étel.")).not.toBeInTheDocument();
    expect(screen.queryByText("Nincs ilyen nevű étel.")).not.toBeInTheDocument();
  });

  it("asks for the list once, not on every keystroke or toggle", async () => {
    const fetchMock = stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    await user.type(search(), "sajt");
    await user.click(filter());
    await user.click(filter());
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/recipes")).toHaveLength(1);
  });

  it("meets the touch and font size conventions on the controls", async () => {
    stubApi(json(DISHES));
    await loaded();
    const user = userEvent.setup();
    expect(search()).toHaveAttribute("type", "search");
    expect(search().className).toMatch(/\btext-base\b/);
    expect(search().className).not.toMatch(/\bsm:text-sm\b/);
    expect(search().className).toMatch(/\bmin-h-10\b/);
    expect(screen.getByText("Csak hozzávaló nélküliek").closest("label")?.className).toMatch(/\bmin-h-10\b/);
    await user.type(search(), "x");
    expect(screen.getByRole("button", { name: "Keresés törlése" }).className).toMatch(/\b(min-h-10|size-10|h-10)\b/);
  });
});
