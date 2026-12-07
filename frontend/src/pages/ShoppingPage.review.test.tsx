// Spec: docs/milestones/03-kifli-order/07-review-screen.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { RangeShoppingPlan, RangeShoppingRequest, ShoppingLine } from "../api/types";
import { ShoppingPage } from "./ShoppingPage";

const TODAY = "2030-03-06";
const RANGE_URL = "/bevasarlas?tol=2030-03-08&ig=2030-03-12";

const use = (recipe_id: number, recipe_title: string, date: string) => ({
  recipe_id, recipe_title, ingredient_name: "joghurt", amount: 250, unit: "g" as const, date,
});

function line(over: Partial<ShoppingLine> = {}): ShoppingLine {
  return {
    product_id: 75933,
    name: "Tarka görög joghurt",
    image_url: null,
    price: 515,
    textual_amount: "400 g",
    pack: { amount: 400, unit: "g" },
    required: 500,
    unit: "g",
    packs: 2,
    leftover: 300,
    cost: 1030,
    warnings: [],
    uses: [use(1, "Gulyásleves", "2030-03-08"), use(1, "Gulyásleves", "2030-03-10")],
    ...over,
  };
}

const EGGS = line({ product_id: 2, name: "Tojás", textual_amount: "10 db", pack: { amount: 10, unit: "pcs" }, unit: "pcs",
  required: 6, packs: 1, leftover: 4, price: 1215, cost: 1215, uses: [use(2, "Rántotta", "2030-03-09")] });

function plan(over: Partial<RangeShoppingPlan> = {}): RangeShoppingPlan {
  return {
    lines: [line(), EGGS],
    home_items: [{ name: "Só", amount: null, unit: null, recipe_titles: ["Gulyásleves"] }],
    total_cost: 2245,
    dishes_without_ingredients: [],
    skipped_ordered: [],
    ...over,
  };
}

let rangeCalls: RangeShoppingRequest[];
let otherCalls: string[];
let respond: (req: RangeShoppingRequest) => RangeShoppingPlan;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  rangeCalls = [];
  otherCalls = [];
  respond = () => plan();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "POST" && url === "/api/shopping/range/plan") {
        const req = JSON.parse(String(init?.body)) as RangeShoppingRequest;
        rangeCalls.push(req);
        return json(respond(req));
      }
      otherCalls.push(`${method} ${url}`);
      return json({ detail: "unexpected" }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/bevasarlas" element={<ShoppingPage today={TODAY} />} />
      </Routes>
    </MemoryRouter>,
  );
}

const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 30));
});
const card = (name: string) => screen.getByRole("listitem", { name });
const packs = (name: string) => screen.getByLabelText(`Csomagok száma: ${name}`) as HTMLInputElement;
const more = (name: string) => screen.getByRole("button", { name: `Eggyel több: ${name}` });
const less = (name: string) => screen.getByRole("button", { name: `Eggyel kevesebb: ${name}` });
const total = () => screen.getByText("Összesen").parentElement!;

describe("ShoppingPage: review", () => {
  it("shows each line with its dishes and days, the home list and the total", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    expect(within(card("Tarka görög joghurt")).getByText("Gulyásleves: márc. 8., márc. 10.")).toBeInTheDocument();
    expect(within(card("Tojás")).getByText("Rántotta: márc. 9.")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Otthon megvan" })).getByText("Só")).toBeInTheDocument();
    expect(total()).toHaveTextContent("2 245 Ft");
  });

  it("updates the line, its leftover and the total locally when a pack is added, without a new request", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    await userEvent.click(more("Tarka görög joghurt"));
    expect(packs("Tarka görög joghurt")).toHaveValue(3);
    const yoghurt = within(card("Tarka görög joghurt"));
    expect(yoghurt.getByText("1 545 Ft")).toBeInTheDocument();
    expect(yoghurt.getByText("Marad: 700 g")).toBeInTheDocument();
    expect(yoghurt.getByText("Javasolt: 2 csomag")).toBeInTheDocument();
    expect(total()).toHaveTextContent("2 760 Ft");
    await settle();
    expect(rangeCalls).toHaveLength(1);
    expect(otherCalls).toEqual([]);
  });

  it("skips a product at 0 packs: muted, 0 Ft, a shortfall, and out of the total", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tojás");
    fireEvent.change(packs("Tojás"), { target: { value: "0" } });
    const eggs = card("Tojás");
    expect(eggs).toHaveClass("opacity-60");
    expect(within(eggs).getByText("Nem kerül a kosárba.")).toBeInTheDocument();
    expect(within(eggs).getByText("0 Ft")).toBeInTheDocument();
    expect(within(eggs).getByText("Hiányzik: 6 db")).toBeInTheDocument();
    expect(less("Tojás")).toBeDisabled();
    expect(total()).toHaveTextContent("1 030 Ft");
    await userEvent.click(more("Tojás"));
    expect(card("Tojás")).not.toHaveClass("opacity-60");
    expect(total()).toHaveTextContent("2 245 Ft");
    await settle();
    expect(rangeCalls).toHaveLength(1);
  });

  it("drops the suggested-count hint when the count goes back to the plan's", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    await userEvent.click(less("Tarka görög joghurt"));
    expect(within(card("Tarka görög joghurt")).getByText("Hiányzik: 100 g")).toBeInTheDocument();
    expect(screen.getByText("Javasolt: 2 csomag")).toBeInTheDocument();
    await userEvent.click(more("Tarka görög joghurt"));
    expect(screen.queryByText(/Javasolt/)).toBeNull();
    expect(total()).toHaveTextContent("2 245 Ft");
  });

  it("keeps several overrides at once", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    await userEvent.click(more("Tarka görög joghurt"));
    await userEvent.click(more("Tojás"));
    expect(packs("Tarka görög joghurt")).toHaveValue(3);
    expect(packs("Tojás")).toHaveValue(2);
    expect(total()).toHaveTextContent("3 975 Ft");
  });

  it("forgets the overrides when the range changes and still sends no overrides", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    await userEvent.click(more("Tarka görög joghurt"));
    expect(packs("Tarka görög joghurt")).toHaveValue(3);
    fireEvent.change(screen.getByLabelText("Első nap"), { target: { value: "2030-03-09" } });
    await waitFor(() => expect(rangeCalls).toHaveLength(2));
    await waitFor(() => expect(packs("Tarka görög joghurt")).toHaveValue(2));
    expect(screen.queryByText(/Javasolt/)).toBeNull();
    expect(total()).toHaveTextContent("2 245 Ft");
    expect(rangeCalls.map((r) => r.pack_overrides)).toEqual([{}, {}]);
    // Going back to the first range does not bring the old override back.
    fireEvent.change(screen.getByLabelText("Első nap"), { target: { value: "2030-03-08" } });
    await waitFor(() => expect(rangeCalls).toHaveLength(3));
    await waitFor(() => expect(packs("Tarka görög joghurt")).toHaveValue(2));
  });

  it("forgets the overrides when ordered placements are included or left out again", async () => {
    respond = (req) => plan({ skipped_ordered: req.include_ordered ? [] : [{ dish_id: 1, title: "Gulyásleves", date: "2030-03-09", meal: "ebed" }] });
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    await userEvent.click(more("Tojás"));
    expect(packs("Tojás")).toHaveValue(2);
    await userEvent.click(screen.getByRole("button", { name: "Ezeket is beleszámolom" }));
    await screen.findByText("A már megrendelt ételek is benne vannak.");
    expect(packs("Tojás")).toHaveValue(1);
    await userEvent.click(more("Tojás"));
    await userEvent.click(screen.getByRole("button", { name: "Megrendeltek kihagyása" }));
    await screen.findByText("1 étel kimaradt, mert már megrendelted.");
    expect(packs("Tojás")).toHaveValue(1);
    expect(rangeCalls.map((r) => r.pack_overrides)).toEqual([{}, {}, {}]);
  });

  it("widens the page for the two-column review on desktop", async () => {
    const { container } = renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    expect(container.querySelector(".max-w-5xl")).not.toBeNull();
    expect(container.querySelector(".max-w-3xl")).toBeNull();
  });
});
