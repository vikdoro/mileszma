// Spec: docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { KifliSwitchContext } from "../lib/kifliSwitch";
import { DishEditPage } from "./DishEditPage";

const MEALS = [{ id: "ebed", name: "Ebéd" }];

const SOUR_CREAM_OUT = {
  product_id: 12345,
  name: "Mizo tejföl 20%",
  price: 389,
  image_url: null,
  description: null,
  textual_amount: null,
  pack: { amount: 330, unit: "g" },
  in_stock: false,
};
const CHICKEN = { name: "Csirkemell", amount: 60, unit: "dkg", source: "home", kifli_product: null };
const SOUR_CREAM = { name: "Tejföl", amount: 2, unit: "dl", source: "kifli", kifli_product: SOUR_CREAM_OUT };

const DISH = {
  id: 42,
  title: "Joghurtos csirke",
  servings: 4,
  steps: [],
  notes: "",
  ingredients: [CHICKEN, SOUR_CREAM],
  meals: [],
  side: "none",
  updated_at: "2026-12-01T00:00:00Z",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}

function stubBackend() {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === "/api/settings/meals") return json(MEALS);
      if (url === "/api/recipes/42" && method === "GET") return json(DISH);
      if (url === "/api/kifli/status") return json({ connected: false });
      if (method === "POST" || method === "PUT") return json({ ...DISH, ...body });
      return json({ detail: "not_found" }, 404);
    }),
  );
  return {
    saves: () => calls.filter((c) => c.method === "POST" || c.method === "PUT"),
    kifli: () => calls.filter((c) => c.url.startsWith("/api/kifli/")),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string, on: boolean) {
  return render(
    <KifliSwitchContext.Provider value={on}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/etelek" element={<h1>Ételek</h1>} />
          <Route path="/etelek/uj" element={<DishEditPage />} />
          <Route path="/etelek/:id" element={<DishEditPage />} />
        </Routes>
      </MemoryRouter>
    </KifliSwitchContext.Provider>,
  );
}

async function openDish(on = false) {
  renderAt("/etelek/42", on);
  await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
  await act(async () => {});
}

const amount = (label: string) => screen.getByRole("textbox", { name: `Mennyiség: ${label}` });
const saveButton = () => screen.getByRole("button", { name: "Mentés" });

function expectNoKifliOnPage() {
  expect(screen.queryAllByRole("group", { name: /^Forrás/ })).toEqual([]);
  expect(screen.queryAllByRole("button", { name: "Otthon" })).toEqual([]);
  expect(screen.queryAllByRole("button", { name: "Kifli" })).toEqual([]);
  expect(screen.queryAllByRole("group", { name: /^Kifli termék/ })).toEqual([]);
  expect(screen.queryAllByRole("searchbox")).toEqual([]);
  expect(document.body.textContent).not.toMatch(/kifli|csatlakoz/i);
  expect(document.body.textContent).not.toContain(SOUR_CREAM_OUT.name);
}

describe("DishEditPage with Kifli off", () => {
  it("a dish with a linked ingredient shows plain rows and asks nothing of Kifli", async () => {
    const backend = stubBackend();
    await openDish();
    expect(screen.getAllByRole("textbox", { name: /^Hozzávaló neve/ }).map((i) => (i as HTMLInputElement).value)).toEqual([
      "Csirkemell",
      "Tejföl",
    ]);
    expect(amount("Tejföl")).toHaveValue("2");
    expect(screen.getByRole("combobox", { name: "Mértékegység: Tejföl" })).toHaveValue("dl");
    expectNoKifliOnPage();
    expect(backend.kifli()).toEqual([]);
  });

  it("saving unchanged sends every ingredient back exactly as loaded", async () => {
    const backend = stubBackend();
    await openDish();
    await userEvent.click(saveButton());
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(backend.saves()).toHaveLength(1);
    expect(backend.saves()[0]).toMatchObject({ method: "PUT", url: "/api/recipes/42" });
    expect(backend.saves()[0].body?.ingredients).toEqual([CHICKEN, SOUR_CREAM]);
    expect(backend.kifli()).toEqual([]);
  });

  it("a renamed linked ingredient with a new amount keeps its source and product; a new row is saved as home", async () => {
    const backend = stubBackend();
    await openDish();
    const name = screen.getByRole("textbox", { name: "Hozzávaló neve (2.)" });
    await userEvent.clear(name);
    await userEvent.type(name, "Tejföl 20%");
    await userEvent.clear(amount("Tejföl 20%"));
    await userEvent.type(amount("Tejföl 20%"), "3,5");
    await userEvent.click(screen.getByRole("button", { name: "Hozzávaló hozzáadása" }));
    expectNoKifliOnPage();
    const third = screen.getByRole("textbox", { name: "Hozzávaló neve (3.)" });
    await userEvent.type(third, "Só");
    await userEvent.click(saveButton());
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(backend.saves()[0].body?.ingredients).toEqual([
      CHICKEN,
      { name: "Tejföl 20%", amount: 3.5, unit: "dl", source: "kifli", kifli_product: SOUR_CREAM_OUT },
      { name: "Só", amount: null, unit: null, source: "home", kifli_product: null },
    ]);
    expect(backend.kifli()).toEqual([]);
  });

  it("clearing a linked ingredient's amount blocks the save with a message that doesn't mention Kifli", async () => {
    const backend = stubBackend();
    await openDish();
    await userEvent.clear(amount("Tejföl"));
    await userEvent.click(saveButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Tejföl: adj meg mennyiséget.");
    expect(alert.textContent).not.toMatch(/kifli/i);
    expectNoKifliOnPage();
    expect(backend.saves()).toEqual([]);
    // Typing the amount back lets it save, still linked.
    await userEvent.type(amount("Tejföl"), "1");
    await userEvent.click(saveButton());
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(backend.saves()[0].body?.ingredients).toEqual([CHICKEN, { ...SOUR_CREAM, amount: 1 }]);
  });

  it("a new dish's ingredients are saved as home", async () => {
    const backend = stubBackend();
    renderAt("/etelek/uj", false);
    await screen.findByRole("heading", { level: 1, name: "Új étel" });
    await act(async () => {});
    expectNoKifliOnPage();
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), "Pogácsa");
    await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (1.)" }), "Liszt");
    await userEvent.type(amount("Liszt"), "500");
    await userEvent.click(saveButton());
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    expect(backend.saves()[0]).toMatchObject({ method: "POST", url: "/api/recipes" });
    expect(backend.saves()[0].body?.ingredients).toEqual([{ name: "Liszt", amount: 500, unit: "g", source: "home", kifli_product: null }]);
    expect(backend.kifli()).toEqual([]);
  });
});

describe("DishEditPage with Kifli on (explicit provider)", () => {
  it("shows the source choice and the product card, and keeps the Kifli amount message", async () => {
    const backend = stubBackend();
    await openDish(true);
    expect(screen.getByRole("group", { name: "Forrás: Tejföl" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Kifli termék: Tejföl" })).toHaveTextContent(SOUR_CREAM_OUT.name);
    await userEvent.clear(amount("Tejföl"));
    await userEvent.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Tejföl: a Kifliről rendelt hozzávalóhoz mennyiség kell.");
    expect(backend.saves()).toEqual([]);
  });
});
