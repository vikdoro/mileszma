// Spec: docs/milestones/04-kifli-switch/02-navigation-and-dish-list-without-kifli.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { KifliSwitchContext, KifliSwitchProvider, useKifliEnabled } from "./kifliSwitch";

let configCalls: number;
let reply: () => Promise<Response>;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  configCalls = 0;
  reply = async () => json({ kifli_enabled: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/config") {
        configCalls += 1;
        return reply();
      }
      return json({ detail: "Not Found" }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe({ name = "probe" }: { name?: string }) {
  const on = useKifliEnabled();
  return <p data-testid={name}>{on ? "on" : "off"}</p>;
}

function deferred() {
  let resolve!: (r: Response) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useKifliEnabled without a provider", () => {
  it("reads as on and makes no request", () => {
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("on");
    expect(configCalls).toBe(0);
  });

  it("reads the value a test provides", () => {
    render(
      <KifliSwitchContext.Provider value={false}>
        <Probe />
      </KifliSwitchContext.Provider>,
    );
    expect(screen.getByTestId("probe")).toHaveTextContent("off");
  });
});

describe("KifliSwitchProvider", () => {
  it("renders nothing until the state has loaded", async () => {
    const d = deferred();
    reply = () => d.promise;
    render(
      <KifliSwitchProvider>
        <Probe />
      </KifliSwitchProvider>,
    );
    expect(screen.queryByTestId("probe")).toBeNull();
    await act(async () => d.resolve(json({ kifli_enabled: true })));
    expect(screen.getByTestId("probe")).toHaveTextContent("on");
  });

  it.each([
    ["on", { kifli_enabled: true }, "on"],
    ["off", { kifli_enabled: false }, "off"],
    ["an unknown extra key", { kifli_enabled: true, later: 1 }, "on"],
    ["a missing key", {}, "off"],
    ["a string instead of a boolean", { kifli_enabled: "true" }, "off"],
    ["null", null, "off"],
  ])("gives %s as %s", async (_label, body, shown) => {
    reply = async () => json(body);
    render(
      <KifliSwitchProvider>
        <Probe />
      </KifliSwitchProvider>,
    );
    expect(await screen.findByTestId("probe")).toHaveTextContent(shown);
  });

  it.each([500, 502, 404])("treats an HTTP %s answer as off", async (status) => {
    reply = async () => json({ detail: "x" }, status);
    render(
      <KifliSwitchProvider>
        <Probe />
      </KifliSwitchProvider>,
    );
    expect(await screen.findByTestId("probe")).toHaveTextContent("off");
  });

  it("treats a network failure as off", async () => {
    reply = async () => {
      throw new TypeError("Failed to fetch");
    };
    render(
      <KifliSwitchProvider>
        <Probe />
      </KifliSwitchProvider>,
    );
    expect(await screen.findByTestId("probe")).toHaveTextContent("off");
  });

  it("treats a body that isn't JSON as off", async () => {
    reply = async () => new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } });
    render(
      <KifliSwitchProvider>
        <Probe />
      </KifliSwitchProvider>,
    );
    expect(await screen.findByTestId("probe")).toHaveTextContent("off");
  });

  it("loads once and shares the state with every consumer", async () => {
    reply = async () => json({ kifli_enabled: false });
    render(
      <KifliSwitchProvider>
        <Probe name="a" />
        <Probe name="b" />
        <Probe name="c" />
      </KifliSwitchProvider>,
    );
    expect(await screen.findByTestId("a")).toHaveTextContent("off");
    expect(screen.getByTestId("b")).toHaveTextContent("off");
    expect(screen.getByTestId("c")).toHaveTextContent("off");
    expect(configCalls).toBe(1);
  });

  it("keeps the loaded state when its children re-render, without asking again", async () => {
    const { rerender } = render(
      <KifliSwitchProvider>
        <Probe name="a" />
      </KifliSwitchProvider>,
    );
    expect(await screen.findByTestId("a")).toHaveTextContent("on");
    rerender(
      <KifliSwitchProvider>
        <Probe name="b" />
      </KifliSwitchProvider>,
    );
    expect(screen.getByTestId("b")).toHaveTextContent("on");
    expect(configCalls).toBe(1);
  });
});
