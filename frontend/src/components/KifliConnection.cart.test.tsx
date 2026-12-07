// Spec: docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { KifliConnectPrompt, KifliConnection } from "./KifliConnection";

const CART_TEXT = "Csak egy próba szöveg.";
const SEARCH_TEXT =
  "Termékeket keresni csak akkor tudsz, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és keress újra.";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const focusWindow = () =>
  act(async () => {
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 0));
  });

describe("KifliConnectPrompt: text", () => {
  it("shows the given explanation instead of the search one, with the same heading and link", () => {
    render(<KifliConnectPrompt text={CART_TEXT} />);
    const prompt = screen.getByRole("status");
    expect(within(prompt).getByText("A Kifli nincs csatlakoztatva.")).toBeInTheDocument();
    expect(within(prompt).getByText(CART_TEXT)).toBeInTheDocument();
    expect(within(prompt).queryByText(SEARCH_TEXT)).toBeNull();
    expect(within(prompt).getByRole("link", { name: "Csatlakozás a Kiflihez" })).toHaveAttribute("href", "/api/kifli/login");
  });
});

describe("KifliConnection: assumeDisconnected", () => {
  it("shows the prompt at once, even before (and regardless of) the first status answer", async () => {
    const fetchMock = vi.fn(async (_url: string) => json({ connected: true }));
    vi.stubGlobal("fetch", fetchMock);
    render(<KifliConnection assumeDisconnected promptText={CART_TEXT} />);
    expect(screen.getByText(CART_TEXT)).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(screen.getByText(CART_TEXT)).toBeInTheDocument();
    expect(screen.queryByText("Kifli csatlakoztatva")).toBeNull();
  });

  it("re-checks on window focus and shows the connected badge once Kifli is connected", async () => {
    const fetchMock = vi.fn(async (_url: string) => json({ connected: true }));
    vi.stubGlobal("fetch", fetchMock);
    render(<KifliConnection assumeDisconnected promptText={CART_TEXT} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    await focusWindow();
    expect(await screen.findByText("Kifli csatlakoztatva")).toBeInTheDocument();
    expect(screen.queryByText(CART_TEXT)).toBeNull();
    expect(fetchMock.mock.calls.every(([url]) => url === "/api/kifli/status")).toBe(true);
  });

  it("without the props behaves as before: nothing until the status says not connected, then the search text", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ connected: false })));
    const { container } = render(<KifliConnection />);
    expect(container).toBeEmptyDOMElement();
    expect(await screen.findByText(SEARCH_TEXT)).toBeInTheDocument();
  });
});
