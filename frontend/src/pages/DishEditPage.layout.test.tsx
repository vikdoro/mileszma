// Spec: docs/milestones/02-dishes-and-ingredients/05-responsive-dish-editor-layout.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";

const MEALS = [
  { id: "ebed", name: "Ebéd" },
  { id: "vacsora", name: "Vacsora" },
];

const YOGHURT = {
  product_id: 75933,
  name: "Tarka görög joghurt",
  price: 515,
  image_url: null,
  description: null,
  textual_amount: "400 g",
  pack: { amount: 400, unit: "g" },
  in_stock: true,
};

const INGREDIENTS = [
  { name: "Liszt", amount: 500, unit: "g", source: "home", kifli_product: null },
  { name: "Joghurt", amount: 2.5, unit: "dl", source: "kifli", kifli_product: YOGHURT },
  { name: "Só", amount: null, unit: null, source: "home", kifli_product: null },
];

const DISH = {
  id: 5,
  title: "Lecsó",
  servings: 4,
  steps: ["Felaprítom", "Megfőzöm"],
  notes: "Csípős",
  ingredients: INGREDIENTS,
  meals: ["ebed"],
  side: "needs_side",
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

// Saves (POST/PUT) are answered from a queue; without one they echo the body back.
function stubBackend(saves: (() => Promise<Response>)[] = []) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === "/api/settings/meals") return json(MEALS);
      if (url === "/api/recipes/5" && method === "GET") return json(DISH);
      if (method === "POST" || method === "PUT") {
        const next = saves.shift();
        return next ? next() : json({ ...DISH, ...body });
      }
      return json({ detail: "not_found" }, 404);
    }),
  );
  return calls;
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

const SECTIONS = ["Alapadatok", "Étkezések és köret", "Hozzávalók", "Elkészítés és megjegyzés"];

function saveBar() {
  const bar = screen.getByRole("button", { name: "Mentés" }).closest(".sticky.bottom-0");
  expect(bar).not.toBeNull();
  return bar as HTMLElement;
}

describe("DishEditPage layout: sections", () => {
  it("groups the form into four named sections, in order, each with a level-2 heading", async () => {
    stubBackend();
    renderAt("/etelek/uj");
    const regions = SECTIONS.map((name) => screen.getByRole("region", { name }));
    for (const [i, name] of SECTIONS.entries()) {
      expect(within(regions[i]).getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    for (let i = 1; i < regions.length; i++) {
      expect(regions[i - 1].compareDocumentPosition(regions[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await within(screen.getByRole("group", { name: "Étkezések" })).findByRole("checkbox", { name: "Ebéd" });
  });

  it("puts each field in its section", async () => {
    stubBackend();
    renderAt("/etelek/uj");
    const basics = screen.getByRole("region", { name: "Alapadatok" });
    expect(within(basics).getByRole("textbox", { name: "Név" })).toBeInTheDocument();
    expect(within(basics).getByRole("spinbutton", { name: "Adag" })).toBeInTheDocument();

    const mealsSide = screen.getByRole("region", { name: "Étkezések és köret" });
    expect(within(mealsSide).getByRole("group", { name: "Étkezések" })).toBeInTheDocument();
    expect(within(mealsSide).getByRole("group", { name: "Köret" })).toBeInTheDocument();

    const ingredients = screen.getByRole("region", { name: "Hozzávalók" });
    expect(within(ingredients).getByRole("textbox", { name: "Hozzávaló neve (1.)" })).toBeInTheDocument();
    expect(within(ingredients).getByRole("button", { name: "Hozzávaló hozzáadása" })).toBeInTheDocument();

    const steps = screen.getByRole("region", { name: "Elkészítés és megjegyzés" });
    expect(within(steps).getByRole("textbox", { name: "Elkészítés (soronként egy lépés)" })).toBeInTheDocument();
    expect(within(steps).getByRole("textbox", { name: "Megjegyzés" })).toBeInTheDocument();
    await within(mealsSide).findByRole("checkbox", { name: "Ebéd" });
  });

  it("lists the ingredient rows as items of one list in the ingredients section", async () => {
    stubBackend();
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    const ingredients = screen.getByRole("region", { name: "Hozzávalók" });
    const list = within(ingredients).getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByRole("textbox", { name: "Hozzávaló neve (1.)" })).toHaveValue("Liszt");
    expect(within(items[1]).getByRole("textbox", { name: "Mennyiség: Joghurt" })).toHaveValue("2.5");
    expect(within(items[1]).getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(within(items[2]).getByRole("combobox", { name: "Mértékegység: Só" })).toHaveValue("");
  });
});

describe("DishEditPage layout: save bar", () => {
  it("keeps Mentés in a sticky bar at the bottom, without Törlés for a new dish", async () => {
    stubBackend();
    renderAt("/etelek/uj");
    const bar = saveBar();
    expect(within(bar).getByRole("button", { name: "Mentés" })).toHaveAttribute("type", "submit");
    expect(within(bar).queryByRole("button", { name: "Törlés" })).toBeNull();
    for (const name of SECTIONS) expect(screen.getByRole("region", { name }).contains(bar)).toBe(false);
    await within(screen.getByRole("group", { name: "Étkezések" })).findByRole("checkbox", { name: "Ebéd" });
  });

  it("holds Törlés and its confirmation in the same bar for an existing dish", async () => {
    stubBackend();
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    const bar = saveBar();
    await userEvent.click(within(bar).getByRole("button", { name: "Törlés" }));
    expect(within(bar).getByText("Biztosan törlöd?")).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Igen, törlöm" })).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: "Mégse" }));
    expect(within(bar).getByRole("button", { name: "Törlés" })).toBeInTheDocument();
  });

  it("shows a validation problem in the bar and sends nothing", async () => {
    const calls = stubBackend();
    renderAt("/etelek/uj");
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(within(saveBar()).getByText("Adj nevet az ételnek.")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Név" }), "Lecsó");
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(within(saveBar()).getByText("Minden hozzávalónak kell név.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("disables Mentés while saving, shows a failed save in the bar, and saves on retry", async () => {
    let release: (r: Response) => void = () => {};
    const held = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    const calls = stubBackend([held]);
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });

    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(screen.getByRole("button", { name: "Mentés" })).toBeDisabled();
    expect(saveBar()).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);

    await act(async () => {
      release(json({ detail: "boom" }, 500));
    });
    expect(within(saveBar()).getByText("A kérés nem sikerült (500).")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mentés" })).toBeEnabled();
    expect(screen.getByRole("heading", { level: 1, name: "Étel szerkesztése" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(2);
  });
});

describe("DishEditPage layout: behaviour kept", () => {
  it("saves a loaded dish back unchanged through the ingredient drafts", async () => {
    const calls = stubBackend();
    renderAt("/etelek/5");
    await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
    await within(screen.getByRole("group", { name: "Étkezések" })).findByRole("checkbox", { name: "Ebéd" });
    await userEvent.click(screen.getByRole("button", { name: "Mentés" }));
    await screen.findByRole("heading", { level: 1, name: "Ételek" });
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.url).toBe("/api/recipes/5");
    expect(put?.body).toEqual({
      title: "Lecsó",
      servings: 4,
      steps: ["Felaprítom", "Megfőzöm"],
      notes: "Csípős",
      ingredients: INGREDIENTS,
      meals: ["ebed"],
      side: "needs_side",
    });
  });

  it("adds and removes ingredient rows, renumbering the fallback labels", async () => {
    stubBackend();
    renderAt("/etelek/uj");
    await userEvent.click(screen.getByRole("button", { name: "Hozzávaló hozzáadása" }));
    await userEvent.click(screen.getByRole("button", { name: "Hozzávaló hozzáadása" }));
    const list = within(screen.getByRole("region", { name: "Hozzávalók" })).getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (3.)" }), "Hagyma");
    await userEvent.click(screen.getByRole("button", { name: "Eltávolítás: 1. hozzávaló" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("textbox", { name: "Hozzávaló neve (2.)" })).toHaveValue("Hagyma");
    expect(screen.getByRole("button", { name: "Eltávolítás: 1. hozzávaló" })).toBeInTheDocument();
    await within(screen.getByRole("group", { name: "Étkezések" })).findByRole("checkbox", { name: "Ebéd" });
  });
});
