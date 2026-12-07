// Spec: docs/milestones/04-kifli-switch/02-navigation-and-dish-list-without-kifli.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { App, AppRoutes } from "./App";
import { KifliSwitchProvider } from "./lib/kifliSwitch";

const SUMMARY = { id: 5, title: "Gulyásleves", servings: 4, ingredient_count: 2, updated_at: "2026-12-01T00:00:00Z", meals: [], side: "none" };
const RANGE = "?tol=2030-03-08&ig=2030-03-12";

let calls: { method: string; url: string }[];
let config: () => Promise<Response>;

function json(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function deferred() {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  calls = [];
  config = async () => json({ kifli_enabled: false });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (url === "/api/config") return config();
      if (url === "/api/kifli/status") return json({ connected: false });
      if (url === "/api/recipes" && method === "GET") return json([SUMMARY]);
      if (url === "/api/settings/meals" || url === "/api/settings/team") return json([]);
      if (url.startsWith("/api/plan?")) return json([]);
      if (url === "/api/shopping/range/plan" && method === "POST")
        return json({ lines: [], home_items: [], total_cost: 0, dishes_without_ingredients: [], skipped_ordered: [] });
      return json({ detail: "Not Found" }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <KifliSwitchProvider>
        <AppRoutes />
        <Where />
      </KifliSwitchProvider>
    </MemoryRouter>,
  );
}

const nav = () => screen.getByRole("navigation", { name: "Fő menü" });
const findNav = () => screen.findByRole("navigation", { name: "Fő menü" });
const navLabels = () => within(nav()).getAllByRole("link").map((a) => a.textContent);
const called = (url: string) => calls.filter((c) => c.url === url).length;
const calledPrefix = (prefix: string) => calls.filter((c) => c.url.startsWith(prefix)).length;

describe("Kifli off", () => {
  it("shows only Terv and Ételek in the menu", async () => {
    renderAt("/");
    await findNav();
    expect(navLabels()).toEqual(["Terv", "Ételek"]);
  });

  it("shows the dish list without the Bevásárlás button or any Kifli badge, and never asks for the Kifli status", async () => {
    renderAt("/etelek");
    expect(await screen.findByText("Gulyásleves")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Új étel" })).toHaveAttribute("href", "/etelek/uj");
    expect(screen.queryAllByRole("link", { name: "Bevásárlás" })).toEqual([]);
    expect(screen.queryByRole("link", { name: "Csatlakozás" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/kifli/i);
    expect(document.body.textContent).not.toMatch(/Bevásárlás/);
    // Give a stray status request time to be made.
    await act(async () => {});
    expect(called("/api/kifli/status")).toBe(0);
  });

  it.each(["/bevasarlas", `/bevasarlas${RANGE}`])("sends %s back to the plan without loading the shopping page", async (path) => {
    renderAt(path);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/$/));
    expect(within(nav()).getByRole("link", { name: "Terv" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(calledPrefix("/api/plan?")).toBeGreaterThan(0));
    expect(screen.queryByRole("heading", { level: 1, name: "Bevásárlás" })).toBeNull();
    expect(calledPrefix("/api/shopping")).toBe(0);
  });

  it("treats a config that fails to load as off", async () => {
    config = async () => json({ detail: "boom" }, 500);
    renderAt("/etelek");
    expect(await screen.findByText("Gulyásleves")).toBeInTheDocument();
    expect(navLabels()).toEqual(["Terv", "Ételek"]);
    expect(screen.queryAllByRole("link", { name: "Bevásárlás" })).toEqual([]);
    expect(called("/api/kifli/status")).toBe(0);
  });

  it("loads the state once while moving between pages", async () => {
    renderAt("/etelek");
    await screen.findByText("Gulyásleves");
    await userEvent.click(within(nav()).getByRole("link", { name: "Terv" }));
    await userEvent.click(within(nav()).getByRole("link", { name: "Ételek" }));
    await screen.findByText("Gulyásleves");
    expect(called("/api/config")).toBe(1);
  });
});

describe("Kifli on", () => {
  beforeEach(() => {
    config = async () => json({ kifli_enabled: true });
  });

  it("shows the three menu entries", async () => {
    renderAt("/");
    await findNav();
    expect(navLabels()).toEqual(["Terv", "Ételek", "Bevásárlás"]);
  });

  it("shows the dish list's Bevásárlás button and connection badge", async () => {
    renderAt("/etelek");
    expect(await screen.findByText("Gulyásleves")).toBeInTheDocument();
    const button = screen.getAllByRole("link", { name: "Bevásárlás" }).filter((a) => !nav().contains(a));
    expect(button.map((a) => a.getAttribute("href"))).toEqual(["/bevasarlas"]);
    expect(await screen.findByText(/Kifli nincs csatlakoztatva/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Csatlakozás" })).toHaveAttribute("href", "/api/kifli/login");
    expect(called("/api/kifli/status")).toBe(1);
  });

  it("opens the shopping page", async () => {
    renderAt(`/bevasarlas${RANGE}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent(`/bevasarlas${RANGE}`);
    expect(within(nav()).getByRole("link", { name: "Bevásárlás" })).toHaveAttribute("aria-current", "page");
  });
});

describe("while the state is loading", () => {
  it("shows nothing Kifli on the dish list and asks Kifli nothing, then shows it once on", async () => {
    const d = deferred();
    config = () => d.promise;
    renderAt("/etelek");
    await act(async () => {});
    expect(document.body.textContent).not.toMatch(/kifli/i);
    expect(document.body.textContent).not.toMatch(/Bevásárlás/);
    expect(called("/api/kifli/status")).toBe(0);
    await act(async () => d.resolve(json({ kifli_enabled: true })));
    expect(await screen.findAllByRole("link", { name: "Bevásárlás" })).toHaveLength(2);
    expect(navLabels()).toEqual(["Terv", "Ételek", "Bevásárlás"]);
  });

  it("neither opens nor leaves the shopping route until it knows, then opens it when on", async () => {
    const d = deferred();
    config = () => d.promise;
    renderAt(`/bevasarlas${RANGE}`);
    await act(async () => {});
    expect(screen.queryByRole("heading", { level: 1, name: "Bevásárlás" })).toBeNull();
    expect(calledPrefix("/api/shopping")).toBe(0);
    expect(calledPrefix("/api/plan?")).toBe(0);
    await act(async () => d.resolve(json({ kifli_enabled: true })));
    expect(await screen.findByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent(`/bevasarlas${RANGE}`);
  });
});

describe("App", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("loads the switch itself: with Kifli off, /bevasarlas lands on the plan and the menu has no Bevásárlás", async () => {
    window.history.replaceState({}, "", `/bevasarlas${RANGE}`);
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(navLabels()).toEqual(["Terv", "Ételek"]);
    expect(called("/api/config")).toBe(1);
    expect(calledPrefix("/api/shopping")).toBe(0);
  });

  it("with Kifli on, opens the shopping page", async () => {
    config = async () => json({ kifli_enabled: true });
    window.history.replaceState({}, "", `/bevasarlas${RANGE}`);
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/bevasarlas");
  });
});
