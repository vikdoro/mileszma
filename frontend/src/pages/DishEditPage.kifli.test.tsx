// Spec: docs/milestones/02-dishes-and-ingredients/04-kifli-connection-state.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";

const MEALS = [{ id: "ebed", name: "Ebéd" }];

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

const PROMPT = "A Kifli nincs csatlakoztatva.";
const OLD_GENERIC = "A Kifli nincs csatlakoztatva. Csatlakoztasd az Ételek oldalon.";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

type Handler = () => Promise<Response>;

// Search and product answers are queued per test; each call takes the next one.
function stubBackend(opts: { search?: Handler[]; product?: Handler[] }) {
  const search = [...(opts.search ?? [])];
  const product = [...(opts.product ?? [])];
  const fetchMock = vi.fn((url: string) => {
    if (url === "/api/settings/meals") return Promise.resolve(json(MEALS));
    if (url.startsWith("/api/kifli/search?")) return (search.shift() ?? (async () => json([])))();
    if (url.startsWith("/api/kifli/products/")) return (product.shift() ?? (async () => json(YOGHURT)))();
    return Promise.resolve(json({ detail: "not_found" }, 404));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const notConnected: Handler = async () => json({ detail: "kifli_not_connected" }, 409);

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openKifliSearch() {
  render(
    <MemoryRouter initialEntries={["/etelek/uj"]}>
      <Routes>
        <Route path="/etelek/uj" element={<DishEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
  await userEvent.type(screen.getByRole("textbox", { name: "Hozzávaló neve (1.)" }), "joghurt");
  const source = screen.getByRole("group", { name: "Forrás: joghurt" });
  await userEvent.click(source.querySelector("button:last-child") as HTMLElement);
  const box = screen.getByRole("searchbox", { name: "Kifli keresés: joghurt" });
  await userEvent.type(box, "joghurt");
  return box;
}

describe("DishEditPage product search: Kifli not connected", () => {
  it("shows the connect explanation, not a generic error, when the search answers 409 kifli_not_connected", async () => {
    stubBackend({ search: [notConnected] });
    await openKifliSearch();
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Csatlakozás a Kiflihez" });
    expect(link).toHaveAttribute("href", "/api/kifli/login");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.queryByText(OLD_GENERIC)).toBeNull();
    expect(screen.queryByText("Nincs találat.")).toBeNull();
    expect(screen.getByRole("searchbox", { name: "Kifli keresés: joghurt" })).toHaveValue("joghurt");
    expect(screen.getByRole("button", { name: "Keresés" })).toBeEnabled();
  });

  it("still shows the generic error for other failures", async () => {
    stubBackend({ search: [async () => json({ detail: "boom" }, 500)] });
    await openKifliSearch();
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    expect(await screen.findByText("A kérés nem sikerült (500).")).toBeInTheDocument();
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(screen.queryByRole("link", { name: "Csatlakozás a Kiflihez" })).toBeNull();
  });

  it("hides the explanation while a retry runs and shows the results once connected", async () => {
    let release: (r: Response) => void = () => {};
    const held: Handler = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    stubBackend({ search: [notConnected, held] });
    await openKifliSearch();
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    await screen.findByText(PROMPT);

    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(screen.getByRole("button", { name: "Keresés" })).toBeDisabled();

    await act(async () => {
      release(json([YOGHURT]));
    });
    expect(screen.getByText("Tarka görög joghurt")).toBeInTheDocument();
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(screen.getByRole("button", { name: "Keresés" })).toBeEnabled();
  });

  it("clears earlier results and shows the explanation when a later search answers 409", async () => {
    stubBackend({ search: [async () => json([YOGHURT]), notConnected] });
    await openKifliSearch();
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    expect(await screen.findByText("Tarka görög joghurt")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
    expect(screen.queryByText("Tarka görög joghurt")).toBeNull();
  });

  it("shows the explanation when picking a result answers 409 kifli_not_connected", async () => {
    stubBackend({ search: [async () => json([YOGHURT])], product: [notConnected] });
    await openKifliSearch();
    await userEvent.click(screen.getByRole("button", { name: "Keresés" }));
    await userEvent.click(await screen.findByRole("button", { name: /Tarka görög joghurt/ }));
    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
    expect(screen.queryByText(OLD_GENERIC)).toBeNull();
    expect(screen.queryByRole("button", { name: "Másik termék" })).toBeNull();
  });
});
