import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ShoppingLine, ShoppingPlan } from "../api/types";
import { ShoppingPlanView } from "./ShoppingPlanView";

function line(over: Partial<ShoppingLine>): ShoppingLine {
  return {
    product_id: 75933,
    name: "Tarka görög joghurt",
    image_url: "https://cdn.kifli.hu/images/grocery/products/75933/a.jpeg",
    price: 515,
    textual_amount: "400 g",
    pack: { amount: 400, unit: "g" },
    required: 500,
    unit: "g",
    packs: 2,
    leftover: 300,
    cost: 1030,
    warnings: [],
    uses: [],
    ...over,
  };
}

const PLAN: ShoppingPlan = {
  lines: [
    line({}),
    line({ product_id: 2, name: "Tojás", textual_amount: "10 db", pack: { amount: 10, unit: "pcs" },
      unit: "pcs", required: 10, packs: 1, leftover: 0, cost: 1215, price: 1215 }),
    line({ product_id: 3, name: "Sajt", textual_amount: "1 csomag", pack: null, required: 150, packs: 1, leftover: null,
      cost: 990, price: 990, warnings: ["unknown_pack_size", "unavailable"] }),
    line({ product_id: 4, name: "Liszt", textual_amount: "1 kg", pack: { amount: 1000, unit: "g" }, leftover: -100, packs: 0, cost: 0, required: 100,
      warnings: ["unit_mismatch"] }),
  ],
  home_items: [
    { name: "Salt", amount: null, unit: null, recipe_titles: ["Tzatziki"] },
    { name: "Milk", amount: 1500, unit: "ml", recipe_titles: ["Pancakes"] },
  ],
  total_cost: 3235,
};

describe("ShoppingPlanView", () => {
  it("renders each Kifli line with image, pack size, cost and need", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.getByRole("img", { name: "Tarka görög joghurt" })).toHaveAttribute(
      "src", "https://cdn.kifli.hu/images/grocery/products/75933/a.jpeg");
    expect(screen.getByText("400 g")).toBeInTheDocument();
    expect(screen.getByText("1 030 Ft")).toBeInTheDocument();
    expect(screen.getByText("Szükséges: 500 g")).toBeInTheDocument();
    expect(screen.getByLabelText("Csomagok száma: Tarka görög joghurt")).toHaveValue(2);
    expect(screen.getByText("Rendelés a Kifliről")).toBeInTheDocument();
  });

  it("describes leftovers", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.getByText("Marad: 300 g")).toBeInTheDocument();
    expect(screen.getByText("Nem marad belőle")).toBeInTheDocument();
    expect(screen.getByText("Hiányzik: 100 g")).toBeInTheDocument();
    expect(screen.queryByText(/left over|leftover|Short by/i)).toBeNull();
  });

  it("shows warnings", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.getByText("Ismeretlen kiszerelés")).toBeInTheDocument();
    expect(screen.getByText("Jelenleg nem kapható")).toBeInTheDocument();
    expect(screen.getByText("A mértékegység nem illik a kiszereléshez")).toBeInTheDocument();
  });

  it("lists home items and total", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.getByText("Otthon megvan")).toBeInTheDocument();
    expect(screen.getByText("Salt")).toBeInTheDocument();
    expect(screen.getByText("ízlés szerint")).toBeInTheDocument();
    expect(screen.getByText("1,5 l")).toBeInTheDocument();
    expect(screen.getByText("Összesen")).toBeInTheDocument();
    expect(screen.getByText("3 235 Ft")).toBeInTheDocument();
  });

  it("reports pack changes", () => {
    const onPacksChange = vi.fn();
    render(<ShoppingPlanView plan={PLAN} onPacksChange={onPacksChange} />);
    fireEvent.change(screen.getByLabelText("Csomagok száma: Tojás"), { target: { value: "3" } });
    expect(onPacksChange).toHaveBeenCalledWith(2, 3);
  });

  it("links every product to its Hungarian Kifli page in a new tab", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    const links = screen.getAllByRole("link", { name: "Megnézem a Kiflin" });
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://www.kifli.hu/75933",
      "https://www.kifli.hu/2",
      "https://www.kifli.hu/3",
      "https://www.kifli.hu/4",
    ]);
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noreferrer");
    }
  });

  it("shows the empty Kifli section in Hungarian", () => {
    render(<ShoppingPlanView plan={{ lines: [], home_items: [], total_cost: 0 }} />);
    expect(screen.getByText("Nincs mit rendelni.")).toBeInTheDocument();
  });

  // M3 feature 6: without a handler the packs field must not look editable.
  it("makes the packs field read-only without onPacksChange, editable with it", () => {
    const { unmount } = render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.getByLabelText("Csomagok száma: Tarka görög joghurt")).toHaveAttribute("readonly");
    unmount();
    render(<ShoppingPlanView plan={PLAN} onPacksChange={vi.fn()} />);
    expect(screen.getByLabelText("Csomagok száma: Tarka görög joghurt")).not.toHaveAttribute("readonly");
  });

  // ---- M3 feature 7: the review screen (docs/milestones/03-kifli-order/07-review-screen.md) ----

  const card = (name: string) => screen.getByRole("listitem", { name });
  const use = (recipe_id: number, recipe_title: string, date: string | null) => ({
    recipe_id, recipe_title, ingredient_name: "joghurt", amount: 100, unit: "g" as const, date,
  });
  const WITH_USES: ShoppingPlan = {
    ...PLAN,
    lines: [
      line({ uses: [use(1, "Gulyásleves", "2030-03-10"), use(2, "Tzatziki", "2030-03-08"), use(1, "Gulyásleves", "2030-03-08")] }),
      ...PLAN.lines.slice(1),
    ],
  };

  it("lists the dishes that use a product, each with its days", () => {
    render(<ShoppingPlanView plan={WITH_USES} />);
    const list = screen.getByRole("list", { name: "Ételek: Tarka görög joghurt" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Gulyásleves: márc. 8., márc. 10.",
      "Tzatziki: márc. 8.",
    ]);
    expect(within(card("Tarka görög joghurt")).getByText("Gulyásleves: márc. 8., márc. 10.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Ételek: Tojás" })).toBeNull();
  });

  it("shows each line as a card holding its own need, packs, leftover, cost and warnings", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    const yoghurt = within(card("Tarka görög joghurt"));
    expect(yoghurt.getByText("Szükséges: 500 g")).toBeInTheDocument();
    expect(yoghurt.getByText("Marad: 300 g")).toBeInTheDocument();
    expect(yoghurt.getByText("1 030 Ft")).toBeInTheDocument();
    expect(yoghurt.getByLabelText("Csomagok száma: Tarka görög joghurt")).toHaveValue(2);
    const cheese = within(card("Sajt"));
    expect(cheese.getByText("Ismeretlen kiszerelés")).toBeInTheDocument();
    expect(cheese.getByText("Jelenleg nem kapható")).toBeInTheDocument();
    expect(within(card("Liszt")).getByText("A mértékegység nem illik a kiszereléshez")).toBeInTheDocument();
  });

  it("falls back to the parsed pack size when Kifli gives no pack text", () => {
    render(<ShoppingPlanView plan={{ ...PLAN, lines: [line({ textual_amount: null, pack: { amount: 1500, unit: "ml" }, unit: "ml" })] }} />);
    expect(within(card("Tarka görög joghurt")).getByText("1,5 l")).toBeInTheDocument();
  });

  it("applies pack overrides to the line and the total and shows the suggested count", () => {
    render(<ShoppingPlanView plan={PLAN} packOverrides={{ 75933: 3 }} onPacksChange={vi.fn()} />);
    const yoghurt = within(card("Tarka görög joghurt"));
    expect(yoghurt.getByLabelText("Csomagok száma: Tarka görög joghurt")).toHaveValue(3);
    expect(yoghurt.getByText("1 545 Ft")).toBeInTheDocument();
    expect(yoghurt.getByText("Marad: 700 g")).toBeInTheDocument();
    expect(yoghurt.getByText("Javasolt: 2 csomag")).toBeInTheDocument();
    expect(screen.getByText("3 750 Ft")).toBeInTheDocument();
    expect(within(card("Tojás")).queryByText(/Javasolt/)).toBeNull();
  });

  it("shows a shortfall when the override is below the need", () => {
    render(<ShoppingPlanView plan={PLAN} packOverrides={{ 75933: 1 }} onPacksChange={vi.fn()} />);
    expect(within(card("Tarka görög joghurt")).getByText("Hiányzik: 100 g")).toHaveClass("text-red-600");
  });

  it("has a stepper that reports one pack more or less", async () => {
    const onPacksChange = vi.fn();
    render(<ShoppingPlanView plan={PLAN} onPacksChange={onPacksChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Eggyel több: Tarka görög joghurt" }));
    expect(onPacksChange).toHaveBeenLastCalledWith(75933, 3);
    await userEvent.click(screen.getByRole("button", { name: "Eggyel kevesebb: Tarka görög joghurt" }));
    expect(onPacksChange).toHaveBeenLastCalledWith(75933, 1);
    expect(screen.getByRole("button", { name: "Eggyel kevesebb: Liszt" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Eggyel több: Liszt" })).toBeEnabled();
  });

  it("stops the stepper at 99 packs", () => {
    render(<ShoppingPlanView plan={PLAN} packOverrides={{ 2: 99 }} onPacksChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Eggyel több: Tojás" })).toBeDisabled();
    expect(screen.getByLabelText("Csomagok száma: Tojás")).toHaveAttribute("max", "99");
    expect(screen.getByLabelText("Csomagok száma: Tojás")).toHaveAttribute("min", "0");
  });

  it("lets the packs field be cleared while typing and restores it on blur", () => {
    const onPacksChange = vi.fn();
    render(<ShoppingPlanView plan={PLAN} onPacksChange={onPacksChange} />);
    const input = screen.getByLabelText("Csomagok száma: Tarka görög joghurt");
    fireEvent.change(input, { target: { value: "" } });
    expect(onPacksChange).not.toHaveBeenCalled();
    expect(input).toHaveValue(null);
    fireEvent.blur(input);
    expect(input).toHaveValue(2);
    fireEvent.change(input, { target: { value: "150" } });
    expect(onPacksChange).toHaveBeenLastCalledWith(75933, 99);
    fireEvent.change(input, { target: { value: "0" } });
    expect(onPacksChange).toHaveBeenLastCalledWith(75933, 0);
  });

  it("has no stepper buttons without onPacksChange", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.queryByRole("button", { name: /Eggyel/ })).toBeNull();
  });

  it("mutes a line with 0 packs, says it stays out of the cart and costs nothing", () => {
    render(<ShoppingPlanView plan={PLAN} onPacksChange={vi.fn()} />);
    const flour = card("Liszt");
    expect(flour).toHaveClass("opacity-60");
    expect(within(flour).getByText("Nem kerül a kosárba.")).toBeInTheDocument();
    expect(within(flour).getByText("0 Ft")).toBeInTheDocument();
    expect(within(flour).getByLabelText("Csomagok száma: Liszt")).toHaveValue(0);
    const yoghurt = card("Tarka görög joghurt");
    expect(yoghurt).not.toHaveClass("opacity-60");
    expect(within(yoghurt).queryByText("Nem kerül a kosárba.")).toBeNull();
  });

  it("lists home items with their amount and the dishes that need them", () => {
    render(<ShoppingPlanView plan={{ ...PLAN, home_items: [{ name: "Tej", amount: 1500, unit: "ml", recipe_titles: ["Palacsinta", "Gulyásleves"] }] }} />);
    const home = screen.getByRole("list", { name: "Otthon megvan" });
    const item = within(home).getByRole("listitem");
    expect(within(item).getByText("Tej")).toBeInTheDocument();
    expect(within(item).getByText("1,5 l")).toBeInTheDocument();
    expect(within(item).getByText("Palacsinta, Gulyásleves")).toBeInTheDocument();
  });

  it("lays lines out as a column on phones and two columns on wide screens, with 40px touch targets", () => {
    render(<ShoppingPlanView plan={PLAN} onPacksChange={vi.fn()} />);
    const list = card("Tarka görög joghurt").closest("ul")!;
    expect(list).toHaveClass("grid");
    expect(list).toHaveClass("lg:grid-cols-2");
    expect(list.className).not.toMatch(/(^|\s)(sm|md):grid-cols-/);
    expect(screen.getByRole("button", { name: "Eggyel több: Tojás" })).toHaveClass("size-10");
    expect(screen.getByRole("button", { name: "Eggyel kevesebb: Tojás" })).toHaveClass("size-10");
    expect(screen.getByLabelText("Csomagok száma: Tojás")).toHaveClass("min-h-10");
    for (const a of screen.getAllByRole("link", { name: "Megnézem a Kiflin" })) expect(a).toHaveClass("min-h-10");
  });
});
