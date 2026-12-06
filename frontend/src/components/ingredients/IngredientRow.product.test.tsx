// Spec: docs/milestones/02-dishes-and-ingredients/06-linking-kifli-products-in-the-editor.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { KifliProduct } from "../../api/types";
import type { IngredientDraft } from "../../lib/ingredientDraft";
import { IngredientRow } from "./IngredientRow";

const PROMPT = "A Kifli nincs csatlakoztatva.";
const OUT_OF_STOCK = "Jelenleg nem kapható";

const YOGHURT_FOUND: KifliProduct = {
  product_id: 75933,
  name: "Tarka görög joghurt",
  price: 515,
  image_url: "https://img.example/75933.jpg",
  description: null,
  textual_amount: "400 g",
  pack: { amount: 400, unit: "g" },
  in_stock: true,
};
const YOGHURT_DETAILS: KifliProduct = { ...YOGHURT_FOUND, image_url: null, description: "Krémes" };
// What gets linked: the details, with the search result's image.
const YOGHURT_LINKED: KifliProduct = { ...YOGHURT_DETAILS, image_url: "https://img.example/75933.jpg" };

const SOUR_CREAM_OUT: KifliProduct = {
  product_id: 12345,
  name: "Mizo tejföl 20%",
  price: 389,
  image_url: null,
  description: null,
  textual_amount: null,
  pack: { amount: 330, unit: "g" },
  in_stock: false,
};

const TOLLE_FOUND: KifliProduct = {
  product_id: 75111,
  name: "Tolle tejföl 20%",
  price: 459,
  image_url: "https://img.example/75111.jpg",
  description: null,
  textual_amount: "330 g",
  pack: { amount: 330, unit: "g" },
  in_stock: true,
};
const TOLLE_DETAILS: KifliProduct = { ...TOLLE_FOUND, image_url: null, description: "Sűrű" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

type Handler = () => Promise<Response>;
const answer = (body: unknown, status = 200): Handler => async () => json(body, status);

function held() {
  let resolve: (r: Response) => void = () => {};
  const handler: Handler = () =>
    new Promise<Response>((r) => {
      resolve = r;
    });
  return { handler, release: (r: Response) => resolve(r) };
}

// Status answers are queued (empty queue: connected). Searches answer by keyword, products by id.
function stubBackend(
  opts: {
    status?: Handler[];
    search?: Record<string, Handler>;
    products?: Record<number, Handler>;
  } = {},
) {
  const status = [...(opts.status ?? [])];
  const calls: string[] = [];
  const fetchMock = vi.fn((url: string) => {
    calls.push(url);
    if (url === "/api/kifli/status") return (status.shift() ?? answer({ connected: true }))();
    if (url.startsWith("/api/kifli/search?")) {
      const q = new URL(url, "http://test").searchParams.get("q") ?? "";
      return (opts.search?.[q] ?? answer([]))();
    }
    const m = /^\/api\/kifli\/products\/(\d+)$/.exec(url);
    if (m) return (opts.products?.[Number(m[1])] ?? answer({ detail: "product_not_found" }, 404))();
    return Promise.resolve(json({ detail: "not_found" }, 404));
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    statusCalls: () => calls.filter((u) => u === "/api/kifli/status").length,
    searchCalls: () => calls.filter((u) => u.startsWith("/api/kifli/search?")).length,
  };
}

function draft(over: Partial<IngredientDraft> = {}): IngredientDraft {
  return { key: 7, name: "Joghurt", amount: "2", unit: "dl", source: "kifli", kifli_product: YOGHURT_LINKED, ...over };
}

function setup(initial: IngredientDraft) {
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
  render(<Harness />);
  return { changes, onRemove, last: () => changes[changes.length - 1] };
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function search(label: string, q: string) {
  const box = screen.getByRole("searchbox", { name: `Kifli keresés: ${label}` });
  await userEvent.clear(box);
  await userEvent.type(box, q);
  await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("IngredientRow product card", () => {
  it("shows the linked product's name, price, pack size, image and Kifli link in a group named after the ingredient, fetching nothing", () => {
    const backend = stubBackend();
    setup(draft());
    const card = screen.getByRole("group", { name: "Kifli termék: Joghurt" });
    expect(within(card).getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(within(card).getByText("515 Ft")).toBeInTheDocument();
    expect(within(card).getByText("400 g")).toBeInTheDocument();
    expect(within(card).queryByText(OUT_OF_STOCK)).toBeNull();
    const img = card.querySelector("img");
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute("src", "https://img.example/75933.jpg");
    expect(img).toHaveAttribute("alt", "");
    const link = within(card).getByRole("link", { name: "Megnézem a Kiflin" });
    expect(link).toHaveAttribute("href", "https://www.kifli.hu/75933");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    expect(within(card).getByRole("button", { name: "Másik termék" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Termék eltávolítása" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(backend.calls).toEqual([]);
  });

  it("marks an out-of-stock product and takes the pack size from the parsed pack when Kifli gave no text", () => {
    stubBackend();
    setup(draft({ name: "Tejföl", kifli_product: SOUR_CREAM_OUT }));
    const card = screen.getByRole("group", { name: "Kifli termék: Tejföl" });
    expect(within(card).getByText("Mizo tejföl 20%")).toBeInTheDocument();
    expect(within(card).getByText("389 Ft")).toBeInTheDocument();
    expect(within(card).getByText("330 g")).toBeInTheDocument();
    expect(within(card).getByText(OUT_OF_STOCK)).toBeInTheDocument();
    expect(card.querySelector("img")).toBeNull();
  });

  it("shows no pack size when neither the text nor the pack is known", () => {
    stubBackend();
    setup(draft({ kifli_product: { ...YOGHURT_LINKED, textual_amount: null, pack: null } }));
    const card = screen.getByRole("group", { name: "Kifli termék: Joghurt" });
    expect(within(card).getByText("515 Ft")).toBeInTheDocument();
    expect(within(card).queryByText("400 g")).toBeNull();
  });

  it("shows no card and no search for an at-home ingredient, even if it still carries a product", () => {
    const backend = stubBackend();
    setup(draft({ source: "home" }));
    expect(screen.queryByRole("group", { name: "Kifli termék: Joghurt" })).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(backend.calls).toEqual([]);
  });
});

describe("IngredientRow: changing the product", () => {
  it("'Másik termék' opens the search below the card, keeps the product and focuses the search box", async () => {
    stubBackend();
    const { changes } = setup(draft());
    await userEvent.click(screen.getByRole("button", { name: "Másik termék" }));
    expect(changes).toHaveLength(0);
    const card = screen.getByRole("group", { name: "Kifli termék: Joghurt" });
    expect(within(card).getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Másik termék" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Termék eltávolítása" })).toBeNull();
    const box = screen.getByRole("searchbox", { name: "Kifli keresés: Joghurt" });
    expect(box).toHaveFocus();
    expect(screen.getByRole("button", { name: "Mégse: Joghurt" })).toBeInTheDocument();
  });

  it("'Mégse' closes the search without changing the draft and returns focus to 'Másik termék'", async () => {
    stubBackend();
    const { changes } = setup(draft());
    await userEvent.click(screen.getByRole("button", { name: "Másik termék" }));
    await userEvent.click(screen.getByRole("button", { name: "Mégse: Joghurt" }));
    expect(changes).toHaveLength(0);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Másik termék" })).toHaveFocus();
  });

  it("picking a result replaces the product with the new snapshot in one change", async () => {
    stubBackend({ search: { tejföl: answer([TOLLE_FOUND]) }, products: { 75111: answer(TOLLE_DETAILS) } });
    const initial = draft({ name: "Tejföl", kifli_product: SOUR_CREAM_OUT });
    const { changes, last } = setup(initial);
    await userEvent.click(screen.getByRole("button", { name: "Másik termék" }));
    await search("Tejföl", "tejföl");
    await userEvent.click(await screen.findByRole("button", { name: /Tolle tejföl 20%/ }));
    const card = await screen.findByRole("group", { name: "Kifli termék: Tejföl" });
    expect(within(card).getByText("Tolle tejföl 20%")).toBeInTheDocument();
    expect(within(card).queryByText("Mizo tejföl 20%")).toBeNull();
    expect(changes).toHaveLength(1);
    expect(last()).toEqual({ ...initial, kifli_product: { ...TOLLE_DETAILS, image_url: "https://img.example/75111.jpg" } });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(within(card).getByRole("button", { name: "Másik termék" })).toHaveFocus();
  });

  it("keeps the old product and the open search when fetching the new product's details fails", async () => {
    stubBackend({ search: { tejföl: answer([TOLLE_FOUND]) }, products: { 75111: answer({ detail: "boom" }, 500) } });
    const { changes } = setup(draft({ name: "Tejföl", kifli_product: SOUR_CREAM_OUT }));
    await userEvent.click(screen.getByRole("button", { name: "Másik termék" }));
    await search("Tejföl", "tejföl");
    await userEvent.click(await screen.findByRole("button", { name: /Tolle tejföl 20%/ }));
    expect(await screen.findByText("A kérés nem sikerült (500).")).toBeInTheDocument();
    expect(changes).toHaveLength(0);
    const card = screen.getByRole("group", { name: "Kifli termék: Tejföl" });
    expect(within(card).getByText("Mizo tejföl 20%")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: Tejföl" })).toBeInTheDocument();
  });

  it("switching to Otthon while changing and back to Kifli shows the card again without the search", async () => {
    stubBackend();
    const { last } = setup(draft());
    await userEvent.click(screen.getByRole("button", { name: "Másik termék" }));
    const source = screen.getByRole("group", { name: "Forrás: Joghurt" });
    await userEvent.click(within(source).getByRole("button", { name: "Otthon" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    await userEvent.click(within(source).getByRole("button", { name: "Kifli" }));
    expect(last()).toEqual(draft());
    expect(screen.getByRole("button", { name: "Másik termék" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("IngredientRow: removing the product", () => {
  it("clears the product, keeps the Kifli source and opens the search with focus", async () => {
    stubBackend();
    const { changes, last } = setup(draft());
    await userEvent.click(screen.getByRole("button", { name: "Termék eltávolítása" }));
    expect(changes).toHaveLength(1);
    expect(last()).toEqual(draft({ kifli_product: null }));
    expect(screen.queryByRole("group", { name: "Kifli termék: Joghurt" })).toBeNull();
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: Joghurt" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Mégse: Joghurt" })).toBeNull();
  });

  it("an at-home switch after removing saves no product", async () => {
    stubBackend();
    const { last } = setup(draft());
    await userEvent.click(screen.getByRole("button", { name: "Termék eltávolítása" }));
    const source = screen.getByRole("group", { name: "Forrás: Joghurt" });
    await userEvent.click(within(source).getByRole("button", { name: "Otthon" }));
    expect(last()).toEqual(draft({ source: "home", kifli_product: null }));
  });
});

describe("IngredientRow search area and the Kifli connection", () => {
  it("checks the status when the search area appears and explains how to connect before any search", async () => {
    const backend = stubBackend({ status: [answer({ connected: false })] });
    setup(draft({ source: "home", kifli_product: null }));
    expect(backend.calls).toEqual([]);
    const source = screen.getByRole("group", { name: "Forrás: Joghurt" });
    await userEvent.click(within(source).getByRole("button", { name: "Kifli" }));
    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Csatlakozás a Kiflihez" })).toHaveAttribute("href", "/api/kifli/login");
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: Joghurt" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Keresés" })).toBeEnabled();
    expect(backend.statusCalls()).toBe(1);
    expect(backend.searchCalls()).toBe(0);
  });

  it("shows no explanation when connected", async () => {
    stubBackend({ status: [answer({ connected: true })] });
    setup(draft({ kifli_product: null }));
    await settle();
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: Joghurt" })).toBeInTheDocument();
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it("shows no explanation when the status check fails", async () => {
    const backend = stubBackend({ status: [answer({ detail: "boom" }, 500)] });
    setup(draft({ kifli_product: null }));
    await settle();
    expect(backend.statusCalls()).toBe(1);
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(screen.queryByText("A kérés nem sikerült (500).")).toBeNull();
  });

  it("hides the explanation once a search succeeds", async () => {
    stubBackend({ status: [answer({ connected: false })], search: { joghurt: answer([YOGHURT_FOUND]) } });
    setup(draft({ kifli_product: null }));
    await screen.findByText(PROMPT);
    await search("Joghurt", "joghurt");
    expect(await screen.findByRole("button", { name: /Tarka görög joghurt/ })).toBeInTheDocument();
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it("notices a connection made in another tab when the window regains focus", async () => {
    const backend = stubBackend({ status: [answer({ connected: false }), answer({ connected: true })] });
    setup(draft({ kifli_product: null }));
    await screen.findByText(PROMPT);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await settle();
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(backend.statusCalls()).toBe(2);
  });

  it("does not let a late status answer override what a search learned", async () => {
    const pending = held();
    stubBackend({ status: [pending.handler], search: { joghurt: answer([YOGHURT_FOUND]) } });
    setup(draft({ kifli_product: null }));
    await search("Joghurt", "joghurt");
    await screen.findByRole("button", { name: /Tarka görög joghurt/ });
    await act(async () => {
      pending.release(json({ connected: false }));
    });
    await settle();
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it("lists results with price, pack size and stock, and an out-of-stock result can still be picked", async () => {
    stubBackend({
      search: { joghurt: answer([YOGHURT_FOUND, SOUR_CREAM_OUT]) },
      products: { 12345: answer(SOUR_CREAM_OUT) },
    });
    const { last } = setup(draft({ kifli_product: null }));
    await search("Joghurt", "joghurt");
    const yoghurt = await screen.findByRole("button", { name: /Tarka görög joghurt/ });
    expect(within(yoghurt).getByText("515 Ft")).toBeInTheDocument();
    expect(within(yoghurt).getByText("400 g")).toBeInTheDocument();
    expect(within(yoghurt).queryByText(OUT_OF_STOCK)).toBeNull();
    const sourCream = screen.getByRole("button", { name: /Mizo tejföl 20%/ });
    expect(within(sourCream).getByText("389 Ft")).toBeInTheDocument();
    expect(within(sourCream).getByText("330 g")).toBeInTheDocument();
    expect(within(sourCream).getByText(OUT_OF_STOCK)).toBeInTheDocument();
    await userEvent.click(sourCream);
    const card = await screen.findByRole("group", { name: "Kifli termék: Joghurt" });
    expect(within(card).getByText(OUT_OF_STOCK)).toBeInTheDocument();
    expect(last()).toEqual(draft({ kifli_product: SOUR_CREAM_OUT }));
  });
});
