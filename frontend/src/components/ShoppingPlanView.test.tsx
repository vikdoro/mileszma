import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
});
