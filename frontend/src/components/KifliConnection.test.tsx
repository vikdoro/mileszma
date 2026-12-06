// Spec: docs/milestones/02-dishes-and-ingredients/04-kifli-connection-state.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { KifliConnectPrompt, KifliConnection } from "./KifliConnection";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubStatus(response: () => Promise<Response>) {
  const fetchMock = vi.fn((_url: string) => response());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function expectPrompt(scope: HTMLElement) {
  expect(within(scope).getByText("A Kifli nincs csatlakoztatva.")).toBeInTheDocument();
  expect(
    within(scope).getByText(
      "Termékeket keresni csak akkor tudsz, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és keress újra.",
    ),
  ).toBeInTheDocument();
  const link = within(scope).getByRole("link", { name: "Csatlakozás a Kiflihez" });
  expect(link).toHaveAttribute("href", "/api/kifli/login");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noreferrer");
}

describe("KifliConnectPrompt", () => {
  it("explains in Hungarian and links to the login endpoint in a new tab, without fetching anything", () => {
    const fetchMock = stubStatus(async () => json({ connected: true }));
    render(<KifliConnectPrompt />);
    expectPrompt(screen.getByRole("status"));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("KifliConnection", () => {
  it("shows the explanation and the connect link when the status is connected: false", async () => {
    const fetchMock = stubStatus(async () => json({ connected: false }));
    render(<KifliConnection />);
    await screen.findByText("A Kifli nincs csatlakoztatva.");
    expectPrompt(screen.getByRole("status"));
    expect(screen.queryByText("Kifli csatlakoztatva")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/kifli/status");
  });

  it("shows the connected state and no connect link when the status is connected: true", async () => {
    stubStatus(async () => json({ connected: true }));
    render(<KifliConnection />);
    expect(await screen.findByText("Kifli csatlakoztatva")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Kifli csatlakoztatva");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("A Kifli nincs csatlakoztatva.")).toBeNull();
  });

  it("renders nothing while the status is loading", async () => {
    let release: (r: Response) => void = () => {};
    stubStatus(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    const { container } = render(<KifliConnection />);
    expect(container).toBeEmptyDOMElement();
    await act(async () => {
      release(json({ connected: false }));
    });
    expect(screen.getByText("A Kifli nincs csatlakoztatva.")).toBeInTheDocument();
  });

  it("renders nothing when the status request fails", async () => {
    const fetchMock = stubStatus(async () => json({ detail: "boom" }, 500));
    const { container } = render(<KifliConnection />);
    await act(async () => {
      await fetchMock.mock.results[0]?.value;
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });
});
