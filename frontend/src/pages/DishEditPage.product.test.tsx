// Spec: docs/milestones/02-dishes-and-ingredients/06-linking-kifli-products-in-the-editor.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";

const MEALS = [{ id: "ebed", name: "Ebéd" }];
const PROMPT = "A Kifli nincs csatlakoztatva.";

const YOGHURT_FOUND = {
  product_id: 75933,
  name: "Tarka görög joghurt",
  price: 515,
  image_url: "https://img.example/75933.jpg",
  description: null,
  textual_amount: "400 g",
  pack: { amount: 400, unit: "g" },
  in_stock: true,
};
const YOGHURT_DETAILS = { ...YOGHURT_FOUND, image_url: null, description: "Krémes" };
const YOGHURT_LINKED = { ...YOGHURT_DETAILS, image_url: "https://img.example/75933.jpg" };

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
const TOLLE_FOUND = {
  product_id: 75111,
  name: "Tolle tejföl 20%",
  price: 459,
  image_url: "https://img.example/75111.jpg",
  description: null,
  textual_amount: "330 g",
  pack: { amount: 330, unit: "g" },
  in_stock: true,
};
const TOLLE_DETAILS = { ...TOLLE_FOUND, image_url: null, description: "Sűrű" };
const TOLLE_LINKED = { ...TOLLE_DETAILS, image_url: "https://img.example/75111.jpg" };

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

function stubBackend(opts: { dish?: unknown; connected?: boolean } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === "/api/settings/meals") return json(MEALS);
      if (url === "/api/recipes/42" && method === "GET") return json(opts.dish ?? DISH);
      if (url === "/api/kifli/status") return json({ connected: opts.connected ?? true });
      if (url === "/api/kifli/search?q=joghurt") return json([YOGHURT_FOUND]);
      if (url === `/api/kifli/search?q=${encodeURIComponent("tejföl")}`) return json([TOLLE_FOUND]);
      if (url === "/api/kifli/products/75933") return json(YOGHURT_DETAILS);
      if (url === "/api/kifli/products/75111") return json(TOLLE_DETAILS);
      if (method === "POST" || method === "PUT") return json({ ...DISH, ...body });
      return json({ detail: "not_found" }, 404);
    }),
  );
  return {
    calls,
    saves: () => calls.filter((c) => c.method === "POST" || c.method === "PUT"),
    kifli: () => calls.filter((c) => c.url.startsWith("/api/kifli/")),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/etelek" element={<h1>Ételek</h1>} />
        <Route path="/etelek/uj" element={<DishEditPage />} />
        <Route path="/etelek/:id" element={<DishEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openDish() {
  renderAt("/etelek/42");
  await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
}

function row(label: string) {
  return screen.getByRole("group", { name: `Forrás: ${label}` }).closest("li") as HTMLElement;
}

async function searchIn(label: string, q: string) {
  const box = screen.getByRole("searchbox", { name: `Kifli keresés: ${label}` });
  await userEvent.type(box, q);
  await userEvent.click(within(row(label)).getByRole("button", { name: "Keresés" }));
}

describe("DishEditPage: linking a Kifli product", () => {
  it("links a product on a new dish, saves its snapshot and shows it when the dish is reopened", async () => {
    const backend = stubBackend();
    const { unmount } = renderAt("/etelek/uj");
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), "Joghurtos csirke");
    await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (1.)" }), "Joghurt");
    await userEvent.type(screen.getByRole("textbox", { name: "Mennyiség: Joghurt" }), "2");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Mértékegység: Joghurt" }), "dl");
    await userEvent.click(within(screen.getByRole("group", { name: "Forrás: Joghurt" })).getByRole("button", { name: "Kifli" }));
    await searchIn("Joghurt", "joghurt");
    await userEvent.click(await screen.findByRole("button", { name: /Tarka görög joghurt/ }));
    await screen.findByRole("group", { name: "Kifli termék: Joghurt" });
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { name: "Ételek" })).toBeInTheDocument();

    const saves = backend.saves();
    expect(saves).toHaveLength(1);
    expect(saves[0].method).toBe("POST");
    expect(saves[0].body?.ingredients).toEqual([
      { name: "Joghurt", amount: 2, unit: "dl", source: "kifli", kifli_product: YOGHURT_LINKED },
    ]);

    unmount();
    stubBackend({ dish: { ...DISH, ...saves[0].body, id: 42 } });
    await openDish();
    const card = screen.getByRole("group", { name: "Kifli termék: Joghurt" });
    expect(within(card).getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(within(card).getByText("515 Ft")).toBeInTheDocument();
    expect(within(card).getByText("400 g")).toBeInTheDocument();
    expect(card.querySelector("img")).toHaveAttribute("src", "https://img.example/75933.jpg");
    expect(within(card).queryByText("Jelenleg nem kapható")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("shows a stored out-of-stock product as such, without asking Kifli anything", async () => {
    const backend = stubBackend();
    await openDish();
    const card = screen.getByRole("group", { name: "Kifli termék: Tejföl" });
    expect(within(card).getByText("Mizo tejföl 20%")).toBeInTheDocument();
    expect(within(card).getByText("389 Ft")).toBeInTheDocument();
    expect(within(card).getByText("330 g")).toBeInTheDocument();
    expect(within(card).getByText("Jelenleg nem kapható")).toBeInTheDocument();
    expect(backend.kifli()).toEqual([]);
  });

  it("'Másik termék' replaces the product in the saved dish and leaves the other ingredients as they were", async () => {
    const backend = stubBackend();
    await openDish();
    await userEvent.click(within(row("Tejföl")).getByRole("button", { name: "Másik termék" }));
    await searchIn("Tejföl", "tejföl");
    await userEvent.click(await screen.findByRole("button", { name: /Tolle tejföl 20%/ }));
    const card = await screen.findByRole("group", { name: "Kifli termék: Tejföl" });
    expect(within(card).getByText("Tolle tejföl 20%")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { name: "Ételek" });
    const saves = backend.saves();
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ method: "PUT", url: "/api/recipes/42" });
    expect(saves[0].body?.ingredients).toEqual([CHICKEN, { ...SOUR_CREAM, kifli_product: TOLLE_LINKED }]);
  });

  it("after 'Termék eltávolítása' the dish saves only once the ingredient is switched to Otthon", async () => {
    const backend = stubBackend();
    await openDish();
    await userEvent.click(within(row("Tejföl")).getByRole("button", { name: "Termék eltávolítása" }));
    expect(screen.queryByRole("group", { name: "Kifli termék: Tejföl" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Tejföl: válassz Kifli terméket.");
    expect(backend.saves()).toHaveLength(0);

    await userEvent.click(within(screen.getByRole("group", { name: "Forrás: Tejföl" })).getByRole("button", { name: "Otthon" }));
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { name: "Ételek" });
    const saves = backend.saves();
    expect(saves).toHaveLength(1);
    expect(saves[0].body?.ingredients).toEqual([
      CHICKEN,
      { name: "Tejföl", amount: 2, unit: "dl", source: "home", kifli_product: null },
    ]);
  });
});

describe("DishEditPage with Kifli not connected", () => {
  it("explains how to connect in the product search area before any search, and still saves at-home ingredients", async () => {
    const backend = stubBackend({ connected: false });
    renderAt("/etelek/uj");
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), "Joghurtos csirke");
    await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (1.)" }), "Só");
    await userEvent.click(screen.getByRole("button", { name: "Hozzávaló hozzáadása" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (2.)" }), "Joghurt");
    await userEvent.type(screen.getByRole("textbox", { name: "Mennyiség: Joghurt" }), "2");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Mértékegység: Joghurt" }), "dl");
    await userEvent.click(within(screen.getByRole("group", { name: "Forrás: Joghurt" })).getByRole("button", { name: "Kifli" }));

    const joghurt = row("Joghurt");
    expect(await within(joghurt).findByText(PROMPT)).toBeInTheDocument();
    expect(within(joghurt).getByRole("link", { name: "Csatlakozás a Kiflihez" })).toHaveAttribute("href", "/api/kifli/login");
    expect(within(row("Só")).queryByText(PROMPT)).toBeNull();

    await userEvent.click(within(screen.getByRole("group", { name: "Forrás: Joghurt" })).getByRole("button", { name: "Otthon" }));
    expect(screen.queryByText(PROMPT)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { name: "Ételek" });

    const saves = backend.saves();
    expect(saves).toHaveLength(1);
    expect(saves[0].body?.ingredients).toEqual([
      { name: "Só", amount: null, unit: null, source: "home", kifli_product: null },
      { name: "Joghurt", amount: 2, unit: "dl", source: "home", kifli_product: null },
    ]);
    expect(backend.kifli().map((c) => c.url)).toEqual(["/api/kifli/status"]);
  });

  it("does not check the Kifli status for a dish whose rows are all at home or already linked", async () => {
    const backend = stubBackend({ connected: false });
    await openDish();
    expect(screen.getByRole("group", { name: "Kifli termék: Tejföl" })).toBeInTheDocument();
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(backend.kifli()).toEqual([]);
  });
});
