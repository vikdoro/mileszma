// Spec: docs/milestones/03-kifli-order/06-shopping-page-for-a-range.md
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AppNav } from "../components/AppNav";
import { PlanPage } from "./PlanPage";
import { ShoppingPage } from "./ShoppingPage";

const TODAY = "2030-03-06"; // a Wednesday

let rangeBodies: unknown[];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  rangeBodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (url === "/api/settings/meals") return json([{ id: "ebed", name: "Ebéd" }]);
        if (url === "/api/settings/team") return json([{ id: "me", name: "Én" }]);
        if (url === "/api/recipes") return json([]);
        if (url.startsWith("/api/plan?")) return json([]);
      }
      if (method === "POST" && url === "/api/shopping/range/plan") {
        rangeBodies.push(JSON.parse(String(init?.body)));
        return json({ lines: [], home_items: [], total_cost: 0, dishes_without_ingredients: [], skipped_ordered: [] });
      }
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
        <Route path="/" element={<PlanPage today={TODAY} />} />
        <Route path="/bevasarlas" element={<ShoppingPage today={TODAY} />} />
      </Routes>
    </MemoryRouter>,
  );
}

const planLink = () => screen.getByRole("link", { name: "Bevásárlás tervezése" });
const navLink = () => within(screen.getByRole("navigation", { name: "Fő menü" })).getByRole("link", { name: "Bevásárlás" });
const where = () => screen.getByTestId("where").textContent;

describe("PlanPage: link to the shopping page", () => {
  it("links to today through the end of a range that holds today", async () => {
    renderAt("/?tol=2030-03-04&ig=2030-03-10");
    await screen.findByTestId("plan-days");
    expect(planLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-10");
    expect(navLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-10");
  });

  it("links to the whole range when it lies in the future", async () => {
    renderAt("/?tol=2030-03-10&ig=2030-03-16");
    expect(planLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-10&ig=2030-03-16");
    expect(navLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-10&ig=2030-03-16");
  });

  it("uses the default plan range when the URL has none", () => {
    renderAt("/");
    expect(planLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-10");
    expect(navLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-10");
  });

  it("follows the plan range when it changes", async () => {
    renderAt("/?tol=2030-03-04&ig=2030-03-10");
    await screen.findByTestId("plan-days");
    fireEvent.change(screen.getByLabelText("Utolsó nap"), { target: { value: "2030-03-12" } });
    expect(where()).toBe("/?tol=2030-03-04&ig=2030-03-12");
    expect(planLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-12");
    expect(navLink()).toHaveAttribute("href", "/bevasarlas?tol=2030-03-06&ig=2030-03-12");
  });

  it("is a 40px touch target", () => {
    renderAt("/");
    expect(planLink()).toHaveClass("min-h-10");
  });

  it("opens the shopping page on those days and loads them", async () => {
    renderAt("/?tol=2030-03-04&ig=2030-03-10");
    await screen.findByTestId("plan-days");
    await userEvent.click(planLink());
    expect(where()).toBe("/bevasarlas?tol=2030-03-06&ig=2030-03-10");
    expect(screen.getByRole("heading", { level: 1, name: "Bevásárlás" })).toBeInTheDocument();
    expect((screen.getByLabelText("Első nap") as HTMLInputElement).value).toBe("2030-03-06");
    expect((screen.getByLabelText("Utolsó nap") as HTMLInputElement).value).toBe("2030-03-10");
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(rangeBodies).toEqual([
      { start: "2030-03-06", end: "2030-03-10", pack_overrides: {}, include_ordered: false, refresh: true },
    ]);
  });

  it("opens the shopping page from the nav link the same way", async () => {
    renderAt("/?tol=2030-03-10&ig=2030-03-16");
    await userEvent.click(navLink());
    expect(where()).toBe("/bevasarlas?tol=2030-03-10&ig=2030-03-16");
    expect(await screen.findByText("Ezekre a napokra nincs mit venni.")).toBeInTheDocument();
  });
});
