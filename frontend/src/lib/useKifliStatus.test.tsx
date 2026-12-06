// Spec: docs/milestones/02-dishes-and-ingredients/06-linking-kifli-products-in-the-editor.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useKifliStatus } from "./useKifliStatus";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

type Handler = () => Promise<Response>;

// Each status request takes the next answer; when the queue is empty it answers connected: true.
function stubStatus(answers: Handler[]) {
  const queue = [...answers];
  const fetchMock = vi.fn((url: string) => {
    if (url !== "/api/kifli/status") return Promise.resolve(json({ detail: "not_found" }, 404));
    return (queue.shift() ?? (async () => json({ connected: true })))();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const answer = (body: unknown, status = 200): Handler => async () => json(body, status);

// A status request that waits until the test releases it.
function held() {
  let resolve: (r: Response) => void = () => {};
  const handler: Handler = () =>
    new Promise<Response>((r) => {
      resolve = r;
    });
  return { handler, release: (r: Response) => resolve(r) };
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function focusWindow() {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await settle();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useKifliStatus", () => {
  it("reads the status once on mount and is unknown until it answers", async () => {
    const fetchMock = stubStatus([answer({ connected: false })]);
    const { result } = renderHook(() => useKifliStatus());
    expect(result.current.connected).toBeNull();
    await settle();
    expect(result.current.connected).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/kifli/status");
  });

  it("reports a connected account", async () => {
    stubStatus([answer({ connected: true })]);
    const { result } = renderHook(() => useKifliStatus());
    await settle();
    expect(result.current.connected).toBe(true);
  });

  it("stays unknown when the status request fails", async () => {
    const fetchMock = stubStatus([answer({ detail: "boom" }, 500)]);
    const { result } = renderHook(() => useKifliStatus());
    await settle();
    expect(result.current.connected).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("checks again when the window regains focus while not connected, noticing a connection made in another tab", async () => {
    const fetchMock = stubStatus([answer({ connected: false }), answer({ connected: true })]);
    const { result } = renderHook(() => useKifliStatus());
    await settle();
    expect(result.current.connected).toBe(false);
    await focusWindow();
    expect(result.current.connected).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not check again on focus once connected", async () => {
    const fetchMock = stubStatus([answer({ connected: true })]);
    renderHook(() => useKifliStatus());
    await settle();
    await focusWindow();
    await focusWindow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("checks again on focus after a failed check", async () => {
    const fetchMock = stubStatus([answer({ detail: "boom" }, 500), answer({ connected: false })]);
    const { result } = renderHook(() => useKifliStatus());
    await settle();
    expect(result.current.connected).toBeNull();
    await focusWindow();
    expect(result.current.connected).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not start a second check while one is still running", async () => {
    const pending = held();
    const fetchMock = stubStatus([pending.handler]);
    const { result } = renderHook(() => useKifliStatus());
    await focusWindow();
    await focusWindow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.release(json({ connected: false }));
    });
    await settle();
    expect(result.current.connected).toBe(false);
  });

  it("takes what a search learned and ignores a status answer that arrives later", async () => {
    const pending = held();
    stubStatus([pending.handler]);
    const { result } = renderHook(() => useKifliStatus());
    act(() => {
      result.current.report(true);
    });
    expect(result.current.connected).toBe(true);
    await act(async () => {
      pending.release(json({ connected: false }));
    });
    await settle();
    expect(result.current.connected).toBe(true);
  });

  it("can learn 'not connected' from a search and then check again on focus", async () => {
    const fetchMock = stubStatus([answer({ connected: true }), answer({ connected: true })]);
    const { result } = renderHook(() => useKifliStatus());
    await settle();
    act(() => {
      result.current.report(false);
    });
    expect(result.current.connected).toBe(false);
    await focusWindow();
    expect(result.current.connected).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops listening after unmount", async () => {
    const pending = held();
    const fetchMock = stubStatus([pending.handler]);
    const { unmount } = renderHook(() => useKifliStatus());
    unmount();
    await act(async () => {
      pending.release(json({ connected: false }));
    });
    await focusWindow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
