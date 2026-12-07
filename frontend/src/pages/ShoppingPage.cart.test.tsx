// Spec: docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { RangeCartRequest, RangeCartResult, RangeShoppingPlan, RangeShoppingRequest, ShoppingLine } from "../api/types";
import { ShoppingPage } from "./ShoppingPage";

const TODAY = "2030-03-06";
const RANGE_URL = "/bevasarlas?tol=2030-03-08&ig=2030-03-12";

const BUTTON = "Berakom a Kifli-kosárba";
const BUSY = "Kosárba rakom…";
const ALL_ZERO = "Minden tételnél 0 csomag van, így nincs mit a kosárba tenni.";
const DONE = "Bekerült a Kifli-kosaradba";
const CHECKOUT = "Tovább a pénztárhoz";
const NO_LINK =
  "A termékek a kosaradban vannak, de a pénztár linkjét nem sikerült lekérni. Nyisd meg a Kiflit, és ott fejezd be a rendelést.";
const CONNECT =
  "A termékeket csak akkor tudjuk a kosaradba tenni, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és nyomd meg újra a gombot.";
const NOTHING =
  "Nincs mit a kosárba tenni: ezeket a napokat közben már megrendelted, vagy nincs bennük rendelnivaló. Töltsd újra a bevásárlást.";
const FAILED = "Nem sikerült a kosárba tenni. Semmi nem lett megrendeltként megjelölve, nyugodtan próbáld újra.";
const CHECKOUT_URL = "https://www.kifli.hu/rendeles/kosar";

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
    uses: [{ recipe_id: 1, recipe_title: "Gulyásleves", ingredient_name: "joghurt", amount: 500, unit: "g", date: "2030-03-08" }],
    ...over,
  };
}

const EGGS = line({
  product_id: 2, name: "Tojás", textual_amount: "10 db", pack: { amount: 10, unit: "pcs" }, unit: "pcs",
  required: 6, packs: 1, leftover: 4, price: 1215, cost: 1215,
  uses: [{ recipe_id: 2, recipe_title: "Rántotta", ingredient_name: "tojás", amount: 6, unit: "pcs", date: "2030-03-09" }],
});

function plan(over: Partial<RangeShoppingPlan> = {}): RangeShoppingPlan {
  return { lines: [line(), EGGS], home_items: [], total_cost: 2245, dishes_without_ingredients: [], skipped_ordered: [], ...over };
}

// The cart answer's plan is built by the backend with the overrides applied; its names are what the result shows.
function cartResult(over: Partial<RangeCartResult> = {}): RangeCartResult {
  return {
    plan: plan({
      lines: [line({ name: "Tarka görög joghurt 400 g", packs: 3, cost: 1545, leftover: 700 }), EGGS],
      total_cost: 2760,
    }),
    added: [{ product_id: 75933, packs: 3 }, { product_id: 2, packs: 1 }],
    checkout_url: CHECKOUT_URL,
    marked_ordered: [
      { dish_id: 1, title: "Gulyásleves", date: "2030-03-08", meal: "ebed" },
      { dish_id: 2, title: "Rántotta", date: "2030-03-09", meal: "reggeli" },
    ],
    ...over,
  };
}

interface Reply {
  status?: number;
  body?: unknown;
  gate?: Promise<void>;
  networkError?: boolean;
}

let rangeCalls: RangeShoppingRequest[];
let cartCalls: RangeCartRequest[];
let statusCalls: number;
let otherCalls: string[];
let respondPlan: (req: RangeShoppingRequest) => RangeShoppingPlan;
let planReply: (() => Reply) | null;
let cartQueue: Reply[];
let kifliConnected: boolean;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  rangeCalls = [];
  cartCalls = [];
  statusCalls = 0;
  otherCalls = [];
  respondPlan = () => plan();
  planReply = null;
  cartQueue = [];
  kifliConnected = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "POST" && url === "/api/shopping/range/plan") {
        const req = JSON.parse(String(init?.body)) as RangeShoppingRequest;
        rangeCalls.push(req);
        const reply = planReply?.();
        if (reply) {
          if (reply.gate) await reply.gate;
          return json(reply.body ?? { detail: "boom" }, reply.status ?? 200);
        }
        return json(respondPlan(req));
      }
      if (method === "POST" && url === "/api/shopping/range/cart") {
        cartCalls.push(JSON.parse(String(init?.body)) as RangeCartRequest);
        const reply = cartQueue.shift() ?? { body: cartResult() };
        if (reply.gate) await reply.gate;
        if (reply.networkError) throw new TypeError("Failed to fetch");
        return json(reply.body ?? { detail: "boom" }, reply.status ?? 200);
      }
      if (method === "GET" && url === "/api/kifli/status") {
        statusCalls += 1;
        return json({ connected: kifliConnected });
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

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
const gate = () => {
  let release = () => {};
  const promise = new Promise<void>((r) => {
    release = r;
  });
  return { promise, release };
};
const bar = () => screen.getByRole("region", { name: "Kosár" });
const cartButton = () => screen.getByRole("button", { name: BUTTON });
const packs = (name: string) => screen.getByLabelText(`Csomagok száma: ${name}`) as HTMLInputElement;
const more = (name: string) => screen.getByRole("button", { name: `Eggyel több: ${name}` });
const first = () => screen.getByLabelText("Első nap") as HTMLInputElement;
const last = () => screen.getByLabelText("Utolsó nap") as HTMLInputElement;
const loaded = () => screen.findByText("Tarka görög joghurt");

describe("ShoppingPage: cart bar", () => {
  it("puts the total and the button in a sticky bottom bar after the review, with one total on the page", async () => {
    renderAt(RANGE_URL);
    await loaded();
    const region = bar();
    expect(region).toHaveClass("sticky", "bottom-0");
    expect(region.className).toContain("pb-[max(0.75rem,env(safe-area-inset-bottom))]");
    expect(screen.getAllByText("Összesen")).toHaveLength(1);
    expect(within(region).getByText("Összesen").parentElement).toHaveTextContent("2 245 Ft");
    const button = within(region).getByRole("button", { name: BUTTON });
    expect(button).toBeEnabled();
    expect(button).toHaveClass("min-h-11");
    const review = screen.getByRole("listitem", { name: "Tojás" });
    expect(review.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await settle();
    expect(cartCalls).toEqual([]);
    expect(statusCalls).toBe(0);
    expect(otherCalls).toEqual([]);
  });

  it("follows the pack edits in the bar's total", async () => {
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(more("Tarka görög joghurt"));
    expect(within(bar()).getByText("Összesen").parentElement).toHaveTextContent("2 760 Ft");
  });

  it("has no bar while loading, after a load error, or without Kifli lines (home items only keep their own total)", async () => {
    const hold = gate();
    planReply = () => ({ body: plan(), gate: hold.promise });
    renderAt(RANGE_URL);
    expect(screen.getByText("Betöltés…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    expect(screen.queryByRole("region", { name: "Kosár" })).toBeNull();
    await act(async () => hold.release());
    await loaded();
    expect(cartButton()).toBeInTheDocument();

    planReply = () => ({ status: 500 });
    fireEvent.change(last(), { target: { value: "2030-03-13" } });
    expect(await screen.findByText("A bevásárlást nem sikerült betölteni.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();

    planReply = null;
    respondPlan = () => plan({ lines: [], total_cost: 0 });
    fireEvent.change(last(), { target: { value: "2030-03-14" } });
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    expect(screen.queryByRole("region", { name: "Kosár" })).toBeNull();

    respondPlan = () => plan({ lines: [], total_cost: 0, home_items: [{ name: "Só", amount: null, unit: null, recipe_titles: [] }] });
    fireEvent.change(last(), { target: { value: "2030-03-15" } });
    expect(await screen.findByText("Só")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    expect(screen.queryByRole("region", { name: "Kosár" })).toBeNull();
    expect(screen.getAllByText("Összesen")).toHaveLength(1);
    expect(cartCalls).toEqual([]);
  });

  it("disables the button with a hint when every line is at 0 packs, and enables it again", async () => {
    renderAt(RANGE_URL);
    await loaded();
    fireEvent.change(packs("Tarka görög joghurt"), { target: { value: "0" } });
    expect(cartButton()).toBeEnabled();
    expect(screen.queryByText(ALL_ZERO)).toBeNull();
    fireEvent.change(packs("Tojás"), { target: { value: "0" } });
    expect(cartButton()).toBeDisabled();
    expect(within(bar()).getByText(ALL_ZERO)).toBeInTheDocument();
    await userEvent.click(cartButton());
    expect(cartCalls).toEqual([]);
    await userEvent.click(more("Tojás"));
    expect(cartButton()).toBeEnabled();
    expect(screen.queryByText(ALL_ZERO)).toBeNull();
  });
});

describe("ShoppingPage: filling the cart", () => {
  it("sends the range, the pack overrides and include_ordered, and nothing else", async () => {
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(more("Tarka görög joghurt"));
    fireEvent.change(packs("Tojás"), { target: { value: "0" } });
    await userEvent.click(cartButton());
    await settle();
    expect(cartCalls).toEqual([
      { start: "2030-03-08", end: "2030-03-12", pack_overrides: { "75933": 3, "2": 0 }, include_ordered: false },
    ]);
  });

  it("sends include_ordered: true when the ordered placements were included", async () => {
    respondPlan = (req) =>
      plan({ skipped_ordered: req.include_ordered ? [] : [{ dish_id: 1, title: "Gulyásleves", date: "2030-03-08", meal: "ebed" }] });
    renderAt(RANGE_URL);
    await userEvent.click(await screen.findByRole("button", { name: "Ezeket is beleszámolom" }));
    await screen.findByText("A már megrendelt ételek is benne vannak.");
    await userEvent.click(cartButton());
    await settle();
    expect(cartCalls).toEqual([{ start: "2030-03-08", end: "2030-03-12", pack_overrides: {}, include_ordered: true }]);
  });

  it("is busy while the request runs: disabled, a busy label, the dates locked, and a second tap sends nothing", async () => {
    const hold = gate();
    cartQueue = [{ body: cartResult(), gate: hold.promise }];
    renderAt(RANGE_URL);
    await loaded();
    const button = cartButton();
    await userEvent.click(button);
    const busy = screen.getByRole("button", { name: BUSY });
    expect(busy).toBeDisabled();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    expect(first()).toBeDisabled();
    expect(last()).toBeDisabled();
    await userEvent.click(busy);
    fireEvent.click(busy);
    await settle();
    expect(cartCalls).toHaveLength(1);
    await act(async () => hold.release());
    expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
    expect(cartCalls).toHaveLength(1);
  });

  it("two taps in the same tick send one request", async () => {
    const hold = gate();
    cartQueue = [{ body: cartResult(), gate: hold.promise }];
    renderAt(RANGE_URL);
    await loaded();
    const button = cartButton();
    act(() => {
      button.click();
      button.click();
    });
    await settle();
    expect(cartCalls).toHaveLength(1);
    await act(async () => hold.release());
    await screen.findByRole("heading", { name: DONE });
  });
});

describe("ShoppingPage: after the cart is filled", () => {
  it("replaces the review with what was added, named from the answer's plan, and the checkout link in a new tab", async () => {
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(more("Tarka görög joghurt"));
    await userEvent.click(cartButton());
    const heading = await screen.findByRole("heading", { name: DONE });
    const result = heading.closest("section")!;
    const items = within(within(result).getByRole("list", { name: DONE })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["Tarka görög joghurt 400 g: 3 csomag", "Tojás: 1 csomag"]);
    const link = within(result).getByRole("link", { name: CHECKOUT });
    expect(link).toHaveAttribute("href", CHECKOUT_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")?.split(" ")).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    expect(link).toHaveClass("min-h-11");
    expect(within(result).getByText("2 étel megjelölve megrendeltként, a következő bevásárlásból kimarad.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Csomagok száma: Tojás")).toBeNull();
    expect(screen.queryByRole("region", { name: "Kosár" })).toBeNull();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    expect(screen.queryByText("Ezekre a napokra nincs mit venni.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not reload the plan after success (the placements are ordered now)", async () => {
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    await screen.findByRole("heading", { name: DONE });
    await settle();
    expect(rangeCalls).toHaveLength(1);
    expect(screen.getByRole("heading", { name: DONE })).toBeInTheDocument();
  });

  it("lists only the products that were added (a 0-pack line is left out) and leaves the marked note out when nothing was marked", async () => {
    cartQueue = [{ body: cartResult({ added: [{ product_id: 2, packs: 1 }], marked_ordered: [] }) }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    const heading = await screen.findByRole("heading", { name: DONE });
    const items = within(screen.getByRole("list", { name: DONE })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["Tojás: 1 csomag"]);
    expect(within(heading.closest("section")!).queryByText(/megjelölve megrendeltként/)).toBeNull();
  });

  it("without a checkout link says the products are in the cart and to open Kifli, with no link", async () => {
    cartQueue = [{ body: cartResult({ checkout_url: null }) }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    const heading = await screen.findByRole("heading", { name: DONE });
    const result = heading.closest("section")!;
    expect(within(result).getByText(NO_LINK)).toBeInTheDocument();
    expect(within(result).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("link", { name: CHECKOUT })).toBeNull();
    expect(within(result).queryByRole("link")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the result when the dates change and loads the plan as usual", async () => {
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    await screen.findByRole("heading", { name: DONE });
    expect(first()).toBeEnabled();
    fireEvent.change(last(), { target: { value: "2030-03-13" } });
    await loaded();
    expect(screen.queryByRole("heading", { name: DONE })).toBeNull();
    expect(rangeCalls).toHaveLength(2);
    expect(rangeCalls[1]).toMatchObject({ start: "2030-03-08", end: "2030-03-13", pack_overrides: {} });
    expect(cartButton()).toBeEnabled();
    expect(packs("Tarka görög joghurt")).toHaveValue(2);
  });
});

describe("ShoppingPage: cart errors", () => {
  it("shows the connect prompt in the bar on 409 kifli_not_connected, not an error, and keeps the review", async () => {
    cartQueue = [{ status: 409, body: { detail: "kifli_not_connected" } }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(more("Tarka görög joghurt"));
    await userEvent.click(cartButton());
    const text = await within(bar()).findByText(CONNECT);
    expect(within(bar()).getByText("A Kifli nincs csatlakoztatva.")).toBeInTheDocument();
    expect(within(bar()).getByRole("link", { name: "Csatlakozás a Kiflihez" })).toHaveAttribute("href", "/api/kifli/login");
    expect(text).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(packs("Tarka görög joghurt")).toHaveValue(3);
    expect(cartButton()).toBeEnabled();
    expect(screen.queryByRole("link", { name: CHECKOUT })).toBeNull();
  });

  it("swaps the connect prompt for the connected badge when the status says connected after a focus", async () => {
    cartQueue = [{ status: 409, body: { detail: "kifli_not_connected" } }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    await within(bar()).findByText(CONNECT);
    await settle();
    kifliConnected = true;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(await within(bar()).findByText("Kifli csatlakoztatva")).toBeInTheDocument();
    expect(screen.queryByText(CONNECT)).toBeNull();
    await userEvent.click(cartButton());
    expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
    expect(cartCalls).toHaveLength(2);
  });

  it("shows a calm note on 400 nothing_to_order and reloads the plan from its button", async () => {
    cartQueue = [{ status: 400, body: { detail: "nothing_to_order" } }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    const note = await within(bar()).findByText(NOTHING);
    expect(note.closest("[role=status]")).not.toBeNull();
    expect(note).not.toHaveClass("text-red-600");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("link", { name: CHECKOUT })).toBeNull();
    const reload = within(bar()).getByRole("button", { name: "Újratöltöm" });
    expect(reload).toHaveClass("min-h-10");
    respondPlan = () => plan({ skipped_ordered: [{ dish_id: 1, title: "Gulyásleves", date: "2030-03-08", meal: "ebed" }] });
    await userEvent.click(reload);
    expect(await screen.findByText("1 étel kimaradt, mert már megrendelted.")).toBeInTheDocument();
    expect(rangeCalls).toHaveLength(2);
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(cartButton()).toBeEnabled();
  });

  it("keeps the plan and the overrides on any other failure, with a message, no link, and a usable button that retries", async () => {
    cartQueue = [{ status: 500, body: { detail: "Internal Server Error" } }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(more("Tarka görög joghurt"));
    await userEvent.click(cartButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(FAILED);
    expect(bar()).toContainElement(alert);
    expect(packs("Tarka görög joghurt")).toHaveValue(3);
    expect(within(bar()).getByText("Összesen").parentElement).toHaveTextContent("2 760 Ft");
    expect(screen.queryByRole("link", { name: CHECKOUT })).toBeNull();
    expect(screen.queryByRole("heading", { name: DONE })).toBeNull();
    expect(cartButton()).toBeEnabled();
    expect(rangeCalls).toHaveLength(1);

    await userEvent.click(cartButton());
    expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
    expect(cartCalls).toHaveLength(2);
    expect(cartCalls[1]).toEqual(cartCalls[0]);
    expect(cartCalls[1].pack_overrides).toEqual({ "75933": 3 });
  });

  it("treats a network failure like any other failure", async () => {
    cartQueue = [{ networkError: true }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
    expect(cartButton()).toBeEnabled();
    expect(screen.getByText("Tarka görög joghurt")).toBeInTheDocument();
  });

  it("clears an error message when the dates change", async () => {
    cartQueue = [{ status: 500 }];
    renderAt(RANGE_URL);
    await loaded();
    await userEvent.click(cartButton());
    await screen.findByRole("alert");
    fireEvent.change(last(), { target: { value: "2030-03-13" } });
    await loaded();
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
