// Spec: docs/milestones/04-kifli-switch/04-ingredients-without-kifli.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { KifliProduct } from "../../api/types";
import type { IngredientDraft } from "../../lib/ingredientDraft";
import { KifliSwitchContext } from "../../lib/kifliSwitch";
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

const linked = (over: Partial<IngredientDraft> = {}): IngredientDraft => ({
  key: 7,
  name: "Joghurt",
  amount: "2",
  unit: "dl",
  source: "kifli",
  kifli_product: YOGHURT,
  ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ connected: false }), { status: 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(initial: IngredientDraft, on: boolean) {
  const changes: IngredientDraft[] = [];
  const onRemove = vi.fn();
  function Harness() {
    const [d, setD] = useState(initial);
    return (
      <ul>
        <IngredientRow
          draft={d}
          index={0}
          onChange={(next) => {
            changes.push(next);
            setD(next);
          }}
          onRemove={onRemove}
        />
      </ul>
    );
  }
  render(
    <KifliSwitchContext.Provider value={on}>
      <Harness />
    </KifliSwitchContext.Provider>,
  );
  return { changes, onRemove, last: () => changes[changes.length - 1] };
}

function expectNoKifli(item: HTMLElement) {
  expect(within(item).queryByRole("group", { name: /^Forrás/ })).toBeNull();
  expect(within(item).queryByRole("button", { name: "Otthon" })).toBeNull();
  expect(within(item).queryByRole("button", { name: "Kifli" })).toBeNull();
  expect(within(item).queryByRole("group", { name: /^Kifli termék/ })).toBeNull();
  expect(within(item).queryByRole("searchbox")).toBeNull();
  expect(within(item).queryByRole("searchbox", { name: /Kifli keresés/ })).toBeNull();
  expect(within(item).queryByRole("link")).toBeNull();
  expect(item.textContent).not.toMatch(/kifli|otthon|csatlakoz/i);
  expect(item.textContent).not.toContain(YOGHURT.name);
}

describe("IngredientRow with Kifli off", () => {
  it("a linked ingredient is a name, an amount, a unit and the remove button; nothing is fetched", async () => {
    setup(linked(), false);
    await act(async () => {});
    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("textbox", { name: "Hozzávaló neve (1.)" })).toHaveValue("Joghurt");
    expect(within(item).getByRole("textbox", { name: "Mennyiség: Joghurt" })).toHaveValue("2");
    expect(within(item).getByRole("combobox", { name: "Mértékegység: Joghurt" })).toHaveValue("dl");
    expect(within(item).getByRole("button", { name: "Eltávolítás: Joghurt" })).toBeInTheDocument();
    expect(within(item).getAllByRole("button")).toHaveLength(1);
    expectNoKifli(item);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a home ingredient looks the same", async () => {
    setup(linked({ name: "Liszt", amount: "500", unit: "g", source: "home", kifli_product: null }), false);
    await act(async () => {});
    const item = screen.getByRole("listitem");
    expectNoKifli(item);
    expect(within(item).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Eltávolítás: Liszt"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a Kifli draft without a product shows no search and no connect prompt", async () => {
    setup(linked({ kifli_product: null }), false);
    await act(async () => {});
    expectNoKifli(screen.getByRole("listitem"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("editing the name, amount and unit keeps the source and the product", async () => {
    const { last, onRemove } = setup(linked(), false);
    const name = screen.getByRole("textbox", { name: "Hozzávaló neve (1.)" });
    await userEvent.clear(name);
    await userEvent.type(name, "Görög joghurt");
    const amount = screen.getByRole("textbox", { name: "Mennyiség: Görög joghurt" });
    await userEvent.clear(amount);
    await userEvent.type(amount, "3,5");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Mértékegység: Görög joghurt" }), "ml");
    expect(last()).toEqual({ key: 7, name: "Görög joghurt", amount: "3,5", unit: "ml", source: "kifli", kifli_product: YOGHURT });
    await userEvent.clear(screen.getByRole("textbox", { name: "Mennyiség: Görög joghurt" }));
    expect(last()).toMatchObject({ amount: "", source: "kifli", kifli_product: YOGHURT });
    await userEvent.click(screen.getByRole("button", { name: "Eltávolítás: Görög joghurt" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("IngredientRow with Kifli on (explicit provider)", () => {
  it("shows the source choice and the product card as before", async () => {
    setup(linked(), true);
    await act(async () => {});
    const item = screen.getByRole("listitem");
    const source = within(item).getByRole("group", { name: "Forrás: Joghurt" });
    expect(within(source).getByRole("button", { name: "Kifli" })).toHaveAttribute("aria-pressed", "true");
    expect(within(source).getByRole("button", { name: "Otthon" })).toHaveAttribute("aria-pressed", "false");
    expect(within(item).getByRole("group", { name: "Kifli termék: Joghurt" })).toHaveTextContent(YOGHURT.name);
  });

  it("a Kifli draft without a product opens the search", async () => {
    setup(linked({ kifli_product: null }), true);
    expect(await screen.findByRole("searchbox", { name: "Kifli keresés: Joghurt" })).toBeInTheDocument();
  });
});
