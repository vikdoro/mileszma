// Spec: docs/milestones/02-dishes-and-ingredients/05-responsive-dish-editor-layout.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { KifliProduct } from "../../api/types";
import type { IngredientDraft } from "../../lib/ingredientDraft";
import { IngredientRow } from "./IngredientRow";

const YOGHURT: KifliProduct = {
  product_id: 75933,
  name: "Tarka görög joghurt",
  price: 515,
  image_url: null,
  description: null,
  textual_amount: "400 g",
  pack: { amount: 400, unit: "g" },
  in_stock: true,
};

function draft(over: Partial<IngredientDraft> = {}): IngredientDraft {
  return { key: 7, name: "Liszt", amount: "500", unit: "g", source: "home", kifli_product: null, ...over };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// A parent that owns the draft, as the editor does: every onChange replaces it.
function setup(initial: IngredientDraft, index = 0) {
  const changes: IngredientDraft[] = [];
  const onRemove = vi.fn();
  function Harness() {
    const [d, setD] = useState(initial);
    return (
      <ul>
        <IngredientRow
          draft={d}
          index={index}
          onChange={(next) => {
            changes.push(next);
            setD(next);
          }}
          onRemove={onRemove}
        />
      </ul>
    );
  }
  render(<Harness />);
  return { changes, onRemove, last: () => changes[changes.length - 1] };
}

let fetchMock: ReturnType<typeof vi.fn>;
function stubFetch(handler: (url: string) => Promise<Response> = async () => json({ detail: "not_found" }, 404)) {
  fetchMock = vi.fn(handler);
  vi.stubGlobal("fetch", fetchMock);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("IngredientRow: draft in", () => {
  it("shows the draft's fields under labels named after the ingredient, inside one list item", () => {
    stubFetch();
    setup(draft({ amount: "1,5", unit: "kg" }), 1);
    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("textbox", { name: "Hozzávaló neve (2.)" })).toHaveValue("Liszt");
    expect(within(item).getByRole("textbox", { name: "Mennyiség: Liszt" })).toHaveValue("1,5");
    expect(within(item).getByRole("combobox", { name: "Mértékegység: Liszt" })).toHaveValue("kg");
    const source = within(item).getByRole("group", { name: "Forrás: Liszt" });
    expect(within(source).getByRole("button", { name: "Otthon" })).toHaveAttribute("aria-pressed", "true");
    expect(within(source).getByRole("button", { name: "Kifli" })).toHaveAttribute("aria-pressed", "false");
    expect(within(item).getByRole("button", { name: "Eltávolítás: Liszt" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the numbered fallback label while the name is blank", () => {
    stubFetch();
    setup(draft({ name: "" }), 2);
    expect(screen.getByRole("textbox", { name: "Hozzávaló neve (3.)" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Mennyiség: 3. hozzávaló" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Forrás: 3. hozzávaló" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Eltávolítás: 3. hozzávaló" })).toBeInTheDocument();
  });

  it("offers no unit plus the eight units, showing pieces as 'db'", () => {
    stubFetch();
    setup(draft());
    const select = screen.getByRole("combobox", { name: "Mértékegység: Liszt" });
    const options = within(select).getAllByRole("option") as HTMLOptionElement[];
    expect(options.map((o) => o.value)).toEqual(["", "g", "dkg", "kg", "ml", "cl", "dl", "l", "pcs"]);
    expect(options.map((o) => o.textContent)).toEqual(["—", "g", "dkg", "kg", "ml", "cl", "dl", "l", "db"]);
  });

  it("shows a linked product's card for a Kifli ingredient", () => {
    stubFetch();
    setup(draft({ name: "Joghurt", source: "kifli", kifli_product: YOGHURT }));
    expect(screen.getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Másik termék" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("IngredientRow: draft out", () => {
  it("reports each edit as a whole new draft with the same key", async () => {
    stubFetch();
    const initial = Object.freeze(draft({ name: "", amount: "", unit: "g" }));
    const { last } = setup(initial);
    await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (1.)" }), "Tojás");
    await userEvent.type(screen.getByRole("textbox", { name: "Mennyiség: Tojás" }), "3");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Mértékegység: Tojás" }), "db");
    expect(last()).toEqual({ key: 7, name: "Tojás", amount: "3", unit: "pcs", source: "home", kifli_product: null });
    expect(initial).toEqual(draft({ name: "", amount: "", unit: "g" }));
  });

  it("can clear the unit", async () => {
    stubFetch();
    const { last } = setup(draft());
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Mértékegység: Liszt" }), "—");
    expect(last()).toMatchObject({ unit: "" });
  });

  it("switches the source and shows the product search only for Kifli", async () => {
    stubFetch();
    const { last } = setup(draft());
    const source = screen.getByRole("group", { name: "Forrás: Liszt" });
    await userEvent.click(within(source).getByRole("button", { name: "Kifli" }));
    expect(last()).toMatchObject({ source: "kifli", kifli_product: null, name: "Liszt", amount: "500" });
    expect(within(source).getByRole("button", { name: "Kifli" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: Liszt" })).toBeInTheDocument();
    await userEvent.click(within(source).getByRole("button", { name: "Otthon" }));
    expect(last()).toMatchObject({ source: "home" });
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  // Changed by feature 6 (06-linking-kifli-products-in-the-editor.md): 'Másik termék' no longer clears the
  // product; it opens the search and keeps the product until a new one is picked. 'Termék eltávolítása' clears it.
  it("opens the product search with 'Másik termék' and keeps the linked product until a new one is picked", async () => {
    stubFetch();
    const { changes } = setup(draft({ name: "Joghurt", source: "kifli", kifli_product: YOGHURT }));
    await userEvent.click(screen.getByRole("button", { name: "Másik termék" }));
    expect(changes).toHaveLength(0);
    expect(screen.getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: Joghurt" })).toBeInTheDocument();
  });

  it("links the picked product with its details and the search result's image", async () => {
    const found = { ...YOGHURT, image_url: "https://img.example/joghurt.jpg" };
    const details = { ...YOGHURT, description: "Krémes", image_url: null };
    stubFetch(async (url) => {
      if (url === "/api/kifli/search?q=joghurt") return json([found]);
      if (url === "/api/kifli/products/75933") return json(details);
      return json({ detail: "not_found" }, 404);
    });
    const { last } = setup(draft({ name: "Joghurt", amount: "2", unit: "dl", source: "kifli" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Kifli keresés: Joghurt" }), "joghurt");
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    await userEvent.click(await screen.findByRole("button", { name: /Tarka görög joghurt/ }));
    expect(await screen.findByRole("button", { name: "Másik termék" })).toBeInTheDocument();
    expect(last()).toEqual({
      key: 7,
      name: "Joghurt",
      amount: "2",
      unit: "dl",
      source: "kifli",
      kifli_product: { ...details, image_url: "https://img.example/joghurt.jpg" },
    });
  });

  it("calls onRemove once and does not change the draft when removed", async () => {
    stubFetch();
    const { changes, onRemove } = setup(draft());
    await userEvent.click(screen.getByRole("button", { name: "Eltávolítás: Liszt" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(changes).toHaveLength(0);
  });
});
