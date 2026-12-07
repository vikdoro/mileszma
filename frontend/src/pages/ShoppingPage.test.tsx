// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { RangeShoppingPlan, RangeShoppingRequest, ShoppingLine } from "../api/types";
import { AppNav } from "../components/AppNav";
import { ShoppingPage } from "./ShoppingPage";

const TODAY = "2030-03-06"; // a Wednesday
const RANGE_URL = "/bevasarlas?tol=2030-03-08&ig=2030-03-12";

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
    uses: [],
    ...over,
  };
}

function plan(over: Partial<RangeShoppingPlan> = {}): RangeShoppingPlan {
  return { lines: [line()], home_items: [], total_cost: 1030, dishes_without_ingredients: [], skipped_ordered: [], ...over };
}

const EMPTY = plan({ lines: [], total_cost: 0 });
const skipped = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ dish_id: 1, title: "Gulyásleves", date: `2030-03-0${7 + i}`, meal: "ebed" }));

interface Reply {
  status?: number;
  body?: unknown;
  gate?: Promise<void>;
}

let rangeCalls: RangeShoppingRequest[];
let otherCalls: string[];
let queue: Reply[];
let respond: (req: RangeShoppingRequest) => Reply;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  rangeCalls = [];
  otherCalls = [];
  queue = [];
  respond = () => ({ body: plan() });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "POST" && url === "/api/shopping/range/plan") {
        const req = JSON.parse(String(init?.body)) as RangeShoppingRequest;
        rangeCalls.push(req);
        const reply = queue.shift() ?? respond(req);
        if (reply.gate) await reply.gate;
        return json(reply.body ?? { detail: "boom" }, reply.status ?? 200);
      }
      otherCalls.push(`${method} ${url}`);
      return json({ detail: "unexpected" }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppNav today={TODAY} />
      <Probe />
      <Routes>
        <Route path="/bevasarlas" element={<ShoppingPage today={TODAY} />} />
        <Route path="/" element={<h1>Terv oldal</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const first = () => screen.getByLabelText("Első nap") as HTMLInputElement;
const last = () => screen.getByLabelText("Utolsó nap") as HTMLInputElement;
const body = (start: string, end: string, include_ordered = false) => ({
  start,
  end,
  pack_overrides: {},
  include_ordered,
  refresh: true,
});
// Lets any extra requests start before the counts are read.
const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 30));
});
const gate = () => {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
};

describe("ShoppingPage: range", () => {
  it("shows the range from the URL and asks the range endpoint for it", async () => {
    renderAt(RANGE_URL);
    expect(screen.getByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(first().value).toBe("2030-03-08");
    expect(last().value).toBe("2030-03-12");
    expect(first()).toHaveAttribute("type", "date");
    expect(last()).toHaveAttribute("min", "2030-03-08");
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    await settle();
    expect(rangeCalls).toEqual([body("2030-03-08", "2030-03-12")]);
    expect(otherCalls).toEqual([]);
  });

  it("uses today through today + 4 when the URL has no range", async () => {
    renderAt("/bevasarlas");
    expect(first().value).toBe(TODAY);
    expect(last().value).toBe("2030-03-10");
    await screen.findByText("Tarka görög joghurt");
    await settle();
    expect(rangeCalls).toEqual([body(TODAY, "2030-03-10")]);
  });

  it("uses the default range when the URL range is invalid", async () => {
    renderAt("/bevasarlas?tol=2030-03-12&ig=2030-03-08");
    expect(first().value).toBe(TODAY);
    expect(last().value).toBe("2030-03-10");
    await screen.findByText("Tarka görög joghurt");
    expect(rangeCalls[0]).toEqual(body(TODAY, "2030-03-10"));
  });

  it("reloads the plan for a new first day, past days allowed, and writes it to the URL", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    fireEvent.change(first(), { target: { value: "2030-03-01" } });
    expect(where()).toBe("/bevasarlas?tol=2030-03-01&ig=2030-03-12");
    expect(first().value).toBe("2030-03-01");
    expect(last().value).toBe("2030-03-12");
    await screen.findByText("Tarka görög joghurt");
    await settle();
    expect(rangeCalls).toEqual([body("2030-03-08", "2030-03-12"), body("2030-03-01", "2030-03-12")]);
  });

  it("reloads the plan for a new last day", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    fireEvent.change(last(), { target: { value: "2030-03-20" } });
    expect(where()).toBe("/bevasarlas?tol=2030-03-08&ig=2030-03-20");
    await settle();
    expect(rangeCalls).toEqual([body("2030-03-08", "2030-03-12"), body("2030-03-08", "2030-03-20")]);
  });

  it("moves the last day up when the first day passes it", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    fireEvent.change(first(), { target: { value: "2030-03-15" } });
    expect(where()).toBe("/bevasarlas?tol=2030-03-15&ig=2030-03-15");
    expect(last().value).toBe("2030-03-15");
    await settle();
    expect(rangeCalls.at(-1)).toEqual(body("2030-03-15", "2030-03-15"));
  });

  it("ignores an emptied date field", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    fireEvent.change(first(), { target: { value: "" } });
    await settle();
    expect(where()).toBe(RANGE_URL);
    expect(rangeCalls).toHaveLength(1);
  });

  it("links back to the plan on the shopping days", async () => {
    renderAt(RANGE_URL);
    const back = screen.getByRole("link", { name: "Vissza a tervhez" });
    expect(back).toHaveAttribute("href", "/?tol=2030-03-08&ig=2030-03-12");
    await userEvent.click(back);
    expect(where()).toBe("/?tol=2030-03-08&ig=2030-03-12");
  });
});

describe("ShoppingPage: the plan", () => {
  // Changed by M3 feature 7 (docs/milestones/03-kifli-order/07-review-screen.md): the packs are editable now.
  it("shows the plan with editable packs and no old hand-picked UI", async () => {
    renderAt(RANGE_URL);
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.getByText("Összesen")).toBeInTheDocument();
    expect(screen.getAllByText("1 030 Ft").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Csomagok száma: Tarka görög joghurt")).not.toHaveAttribute("readonly");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Tervezés" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hozzáadás a Kifli kosárhoz" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Vissza az ételekhez" })).toBeNull();
    expect(screen.queryByText("Ezekre a napokra nincs mit venni.")).toBeNull();
  });

  it("says there is nothing to buy for an empty range", async () => {
    respond = () => ({ body: EMPTY });
    renderAt(RANGE_URL);
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
    expect(screen.queryByText("Összesen")).toBeNull();
    expect(screen.queryByText(/kimaradt/)).toBeNull();
  });

  it("shows home items even when there is nothing to order", async () => {
    respond = () => ({ body: plan({ lines: [], total_cost: 0, home_items: [{ name: "Só", amount: null, unit: null, recipe_titles: ["Lecsó"] }] }) });
    renderAt(RANGE_URL);
    expect(await screen.findByText("Otthon megvan")).toBeInTheDocument();
    expect(screen.getByText("Só")).toBeInTheDocument();
    expect(screen.queryByText("Ezekre a napokra nincs mit venni.")).toBeNull();
  });

  it("shows loading while the request runs, then the plan", async () => {
    const g = gate();
    queue = [{ body: plan(), gate: g.promise }];
    renderAt(RANGE_URL);
    expect(await screen.findByText("Betöltés…")).toBeInTheDocument();
    expect(screen.queryByText("Tarka görög joghurt")).toBeNull();
    await act(async () => g.open());
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.queryByText("Betöltés…")).toBeNull();
  });

  it("hides the previous plan while a new range loads", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    const g = gate();
    queue = [{ body: EMPTY, gate: g.promise }];
    fireEvent.change(last(), { target: { value: "2030-03-13" } });
    expect(await screen.findByText("Betöltés…")).toBeInTheDocument();
    expect(screen.queryByText("Tarka görög joghurt")).toBeNull();
    await act(async () => g.open());
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
  });

  it("shows an error with a retry that sends the same request again", async () => {
    queue = [{ status: 500, body: { detail: "boom" } }];
    renderAt(RANGE_URL);
    expect(await screen.findByRole("alert")).toHaveTextContent("A bevásárlást nem sikerült betölteni.");
    expect(screen.queryByText("Összesen")).toBeNull();
    const retry = screen.getByRole("button", { name: "Újrapróbálom" });
    expect(retry).toHaveClass("min-h-10");
    await userEvent.click(retry);
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    await settle();
    expect(rangeCalls).toEqual([body("2030-03-08", "2030-03-12"), body("2030-03-08", "2030-03-12")]);
  });

  it("ignores a late response for a range the user has left", async () => {
    const g = gate();
    queue = [{ body: plan({ lines: [line({ product_id: 9, name: "Régi termék" })] }), gate: g.promise }];
    respond = () => ({ body: plan({ lines: [line({ product_id: 8, name: "Új termék" })] }) });
    renderAt(RANGE_URL);
    fireEvent.change(last(), { target: { value: "2030-03-14" } });
    expect(await screen.findByText("Új termék")).toBeInTheDocument();
    await act(async () => g.open());
    await settle();
    expect(screen.getByText("Új termék")).toBeInTheDocument();
    expect(screen.queryByText("Régi termék")).toBeNull();
  });
});

describe("ShoppingPage: ordered placements", () => {
  beforeEach(() => {
    respond = (req) =>
      req.include_ordered
        ? { body: plan({ lines: [line({ packs: 3, cost: 1545 })], total_cost: 1545 }) }
        : { body: plan({ skipped_ordered: skipped(2) }) };
  });

  it("says how many placements were left out and can include them", async () => {
    renderAt(RANGE_URL);
    expect(await screen.findByText("2 étel kimaradt, mert már megrendelted.")).toBeInTheDocument();
    const include = screen.getByRole("button", { name: "Ezeket is beleszámolom" });
    expect(include).toHaveClass("min-h-10");
    await userEvent.click(include);
    expect(await screen.findByText("A már megrendelt ételek is benne vannak.")).toBeInTheDocument();
    expect(screen.getAllByText("1 545 Ft").length).toBeGreaterThan(0);
    expect(screen.queryByText(/kimaradt/)).toBeNull();
    await settle();
    expect(rangeCalls).toEqual([body("2030-03-08", "2030-03-12"), body("2030-03-08", "2030-03-12", true)]);
  });

  it("can leave them out again", async () => {
    renderAt(RANGE_URL);
    await userEvent.click(await screen.findByRole("button", { name: "Ezeket is beleszámolom" }));
    const exclude = await screen.findByRole("button", { name: "Megrendeltek kihagyása" });
    expect(exclude).toHaveClass("min-h-10");
    await userEvent.click(exclude);
    expect(await screen.findByText("2 étel kimaradt, mert már megrendelted.")).toBeInTheDocument();
    await settle();
    expect(rangeCalls.map((c) => c.include_ordered)).toEqual([false, true, false]);
  });

  it("counts placements, one per skipped item", async () => {
    respond = () => ({ body: plan({ skipped_ordered: skipped(1) }) });
    renderAt(RANGE_URL);
    expect(await screen.findByText("1 étel kimaradt, mert már megrendelted.")).toBeInTheDocument();
  });

  it("shows no note when nothing was left out", async () => {
    respond = () => ({ body: plan() });
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    expect(screen.queryByText(/kimaradt/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ezeket is beleszámolom" })).toBeNull();
    expect(screen.queryByText("A már megrendelt ételek is benne vannak.")).toBeNull();
  });

  it("shows the note with the empty message when everything was ordered", async () => {
    respond = (req) => (req.include_ordered ? { body: plan() } : { body: { ...EMPTY, skipped_ordered: skipped(3) } });
    renderAt(RANGE_URL);
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
    expect(screen.getByText("3 étel kimaradt, mert már megrendelted.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ezeket is beleszámolom" }));
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
  });

  it("leaves ordered placements out again after a date change, with one request", async () => {
    renderAt(RANGE_URL);
    await userEvent.click(await screen.findByRole("button", { name: "Ezeket is beleszámolom" }));
    await screen.findByText("A már megrendelt ételek is benne vannak.");
    fireEvent.change(last(), { target: { value: "2030-03-13" } });
    expect(await screen.findByText("2 étel kimaradt, mert már megrendelted.")).toBeInTheDocument();
    await settle();
    expect(rangeCalls).toEqual([
      body("2030-03-08", "2030-03-12"),
      body("2030-03-08", "2030-03-12", true),
      body("2030-03-08", "2030-03-13"),
    ]);
  });

  it("shows no note while loading or after an error", async () => {
    const g = gate();
    queue = [{ body: plan({ skipped_ordered: skipped(2) }), gate: g.promise }];
    renderAt(RANGE_URL);
    await screen.findByText("Betöltés…");
    expect(screen.queryByText(/kimaradt/)).toBeNull();
    await act(async () => g.open());
    await screen.findByText("2 étel kimaradt, mert már megrendelted.");
    queue = [{ status: 500 }];
    fireEvent.change(last(), { target: { value: "2030-03-13" } });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/kimaradt/)).toBeNull();
  });
});

describe("ShoppingPage: layout and nav", () => {
  it("gives the date inputs and the back link a 40px touch target, with visible labels", async () => {
    renderAt(RANGE_URL);
    await screen.findByText("Tarka görög joghurt");
    expect(first()).toHaveClass("min-h-10");
    expect(last()).toHaveClass("min-h-10");
    expect(first().closest("label")).toHaveTextContent("Első nap");
    expect(last().closest("label")).toHaveTextContent("Utolsó nap");
    expect(screen.getByRole("link", { name: "Vissza a tervhez" })).toHaveClass("min-h-10");
  });

  it("has a current Bevásárlás nav link that keeps the shopping range", async () => {
    renderAt(RANGE_URL);
    const nav = screen.getByRole("navigation", { name: "Fő menü" });
    const link = within(nav).getByRole("link", { name: "Bevásárlás" });
    expect(link).toHaveAttribute("href", RANGE_URL);
    expect(link).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Terv" })).not.toHaveAttribute("aria-current");
    fireEvent.change(first(), { target: { value: "2030-03-09" } });
    await waitFor(() => expect(link).toHaveAttribute("href", "/bevasarlas?tol=2030-03-09&ig=2030-03-12"));
  });
});
