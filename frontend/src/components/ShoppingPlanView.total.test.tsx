// Spec: docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ShoppingPlan } from "../api/types";
import { ShoppingPlanView } from "./ShoppingPlanView";

const PLAN: ShoppingPlan = {
  lines: [
    {
      product_id: 2, name: "Tojás", image_url: null, price: 1215, textual_amount: "10 db", pack: { amount: 10, unit: "pcs" },
      required: 6, unit: "pcs", packs: 1, leftover: 4, cost: 1215, warnings: [], uses: [],
    },
  ],
  home_items: [{ name: "Só", amount: null, unit: null, recipe_titles: [] }],
  total_cost: 1215,
};

describe("ShoppingPlanView: showTotal", () => {
  it("shows the total by default", () => {
    render(<ShoppingPlanView plan={PLAN} />);
    expect(screen.getByText("Összesen")).toBeInTheDocument();
  });

  it("leaves the total out with showTotal={false}, keeping the lines and the home list", () => {
    render(<ShoppingPlanView plan={PLAN} showTotal={false} />);
    expect(screen.queryByText("Összesen")).toBeNull();
    expect(screen.getByText("Tojás")).toBeInTheDocument();
    expect(screen.getByText("Só")).toBeInTheDocument();
  });
});
