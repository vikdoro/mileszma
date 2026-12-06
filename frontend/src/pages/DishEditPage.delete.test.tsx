// Spec: docs/milestones/02-dishes-and-ingredients/08-deleting-a-dish-in-the-ui.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DishEditPage } from "./DishEditPage";
import { DishesPage } from "./DishesPage";

const MEALS = [
  { id: "ebed", name: "Ebéd" },
  { id: "vacsora", name: "Vacsora" },
];

function dish(id: number, title: string) {
  return { id, title, servings: 4, steps: [], notes: "", ingredients: [], meals: [], side: "none", updated_at: "2026-12-01T00:00:00Z" };
}
const summary = (d: ReturnType<typeof dish>) => ({
  id: d.id,
  title: d.title,
  servings: d.servings,
  ingredient_count: 0,
  updated_at: d.updated_at,
  meals: d.meals,
  side: d.side,
});

function json(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const inUse = (dates: string[]) => json({ detail: { code: "dish_in_use", items: [{ id: 5, name: "Gulyás", dates }] } }, 409);

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}

type Answer = () => Promise<Response> | Response;

// A stateful fake backend: dish 5 "Gulyás" and dish 6 "Lecsó". Each DELETE takes the next answer from
// `deletes` (a function returning a Response, or throwing); without one it deletes the dish (204, or 404 if gone).
// `holdPut` keeps the PUT pending until `releasePut()`.
let releasePut: () => void;
function stubBackend(opts: { deletes?: Answer[]; holdPut?: boolean } = {}) {
  const store = new Map([dish(5, "Gulyás"), dish(6, "Lecsó")].map((d) => [d.id, d]));
  const deletes = [...(opts.deletes ?? [])];
  const calls: Call[] = [];
  let putGate: Promise<void> = Promise.resolve();
  releasePut = () => {};
  if (opts.holdPut) putGate = new Promise((r) => (releasePut = r));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === "/api/settings/meals") return json(MEALS);
      if (url === "/api/kifli/status") return json({ connected: false });
      if (url === "/api/recipes" && method === "GET") return json([...store.values()].map(summary));
      const m = url.match(/^\/api\/recipes\/(\d+)$/);
      if (m) {
        const id = Number(m[1]);
        if (method === "GET") return store.has(id) ? json(store.get(id)) : json({ detail: "recipe_not_found" }, 404);
        if (method === "PUT") {
          await putGate;
          const saved = { ...store.get(id)!, ...(body as object), id };
          store.set(id, saved);
          return json(saved);
        }
        if (method === "DELETE") {
          const next = deletes.shift();
          if (next) return next();
          if (!store.delete(id)) return json({ detail: "recipe_not_found" }, 404);
          return json(null, 204);
        }
      }
      return json({ detail: "not_found" }, 404);
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/etelek" element={<DishesPage />} />
        <Route path="/etelek/:id" element={<DishEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openDish() {
  renderAt("/etelek/5");
  await screen.findByRole("heading", { level: 1, name: "Étel szerkesztése" });
  await within(screen.getByRole("group", { name: "Étkezések" })).findByRole("checkbox", { name: "Ebéd" });
}

function saveBar() {
  const bar = screen.getByRole("button", { name: "Mentés" }).closest(".sticky.bottom-0");
  expect(bar).not.toBeNull();
  return bar as HTMLElement;
}

const btn = (name: string) => within(saveBar()).getByRole("button", { name });
const deletes = (calls: Call[]) => calls.filter((c) => c.method === "DELETE");

async function confirmDelete() {
  await userEvent.click(btn("Törlés"));
  await userEvent.click(btn("Igen, törlöm"));
}

async function onList() {
  expect(await screen.findByRole("heading", { level: 1, name: "Ételek" })).toBeInTheDocument();
  await screen.findByText("Lecsó");
}

const BLOCKED_TWO = "Nem törölhető, mert be van tervezve: dec. 10., dec. 12. Előbb vedd ki a tervből.";

describe("DishEditPage delete: confirmation and success", () => {
  it("sends nothing until the deletion is confirmed, and Mégse sends nothing", async () => {
    const calls = stubBackend();
    await openDish();
    await userEvent.click(btn("Törlés"));
    expect(within(saveBar()).getByText("Biztosan törlöd?")).toBeInTheDocument();
    expect(deletes(calls)).toEqual([]);
    await userEvent.click(btn("Mégse"));
    expect(btn("Törlés")).toBeInTheDocument();
    expect(deletes(calls)).toEqual([]);
    expect(screen.getByRole("textbox", { name: "Név" })).toHaveValue("Gulyás");
  });

  it("deletes an unused dish once, and the dish list it returns to no longer has it", async () => {
    const calls = stubBackend();
    await openDish();
    await confirmDelete();
    await onList();
    expect(screen.queryByText("Gulyás")).toBeNull();
    expect(deletes(calls)).toEqual([{ method: "DELETE", url: "/api/recipes/5", body: null }]);
    expect(calls.filter((c) => c.method === "PUT" || c.method === "POST")).toEqual([]);
  });

  it("treats a 404 as already deleted: back to the list, no error", async () => {
    stubBackend({ deletes: [() => json({ detail: "recipe_not_found" }, 404)] });
    await openDish();
    await confirmDelete();
    await onList();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("DishEditPage delete: dish used on an active day", () => {
  it("shows the blocking dates in the save bar, closes the confirmation and keeps the dish on the page", async () => {
    const calls = stubBackend({ deletes: [() => inUse(["2026-12-10", "2026-12-12"])] });
    await openDish();
    await confirmDelete();
    expect(await within(saveBar()).findByRole("alert")).toHaveTextContent(BLOCKED_TWO);
    expect(within(saveBar()).queryByText("Biztosan törlöd?")).toBeNull();
    expect(within(saveBar()).queryByRole("button", { name: "Igen, törlöm" })).toBeNull();
    expect(btn("Törlés")).toBeEnabled();
    expect(btn("Mentés")).toBeEnabled();
    expect(screen.getByRole("heading", { level: 1, name: "Étel szerkesztése" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Név" })).toHaveValue("Gulyás");
    expect(deletes(calls)).toHaveLength(1);
  });

  it("shows at most three dates and counts the rest", async () => {
    stubBackend({ deletes: [() => inUse(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-20", "2027-01-03"])] });
    await openDish();
    await confirmDelete();
    expect(await within(saveBar()).findByRole("alert")).toHaveTextContent(
      "Nem törölhető, mert be van tervezve: dec. 10., dec. 11., dec. 12. és még 2 napon. Előbb vedd ki a tervből.",
    );
  });

  it("keeps unsaved edits, which can then be saved", async () => {
    const calls = stubBackend({ deletes: [() => inUse(["2026-12-10", "2026-12-12"])] });
    await openDish();
    const name = screen.getByRole("textbox", { name: "Név" });
    await userEvent.clear(name);
    await userEvent.type(name, "Gulyásleves");
    await userEvent.type(screen.getByRole("textbox", { name: "Megjegyzés" }), "Csípős");
    await confirmDelete();
    await within(saveBar()).findByRole("alert");
    expect(screen.getByRole("textbox", { name: "Név" })).toHaveValue("Gulyásleves");
    expect(screen.getByRole("textbox", { name: "Megjegyzés" })).toHaveValue("Csípős");
    expect(calls.filter((c) => c.method === "PUT")).toEqual([]);

    await userEvent.click(btn("Mentés"));
    await screen.findByText("Gulyásleves");
    const put = calls.filter((c) => c.method === "PUT");
    expect(put).toHaveLength(1);
    expect(put[0].body).toMatchObject({ title: "Gulyásleves", notes: "Csípős" });
  });

  it("leaves the dish in the dish list", async () => {
    stubBackend({ deletes: [() => inUse(["2026-12-10"])] });
    await openDish();
    await confirmDelete();
    await within(saveBar()).findByRole("alert");
    await userEvent.click(screen.getByRole("link", { name: "Vissza az ételekhez" }));
    await onList();
    expect(screen.getByText("Gulyás")).toBeInTheDocument();
  });

  it("a new attempt clears the message, and can then succeed", async () => {
    let release: (r: Response) => void = () => {};
    const held = new Promise<Response>((r) => (release = r));
    stubBackend({ deletes: [() => inUse(["2026-12-10"]), () => held] });
    await openDish();
    await confirmDelete();
    await within(saveBar()).findByRole("alert");
    await confirmDelete();
    expect(within(saveBar()).queryByRole("alert")).toBeNull();
    await act(async () => release(json(null, 204)));
    await onList();
  });
});

describe("DishEditPage delete: while it runs", () => {
  it("disables Mentés, Igen, törlöm and Mégse until the answer arrives", async () => {
    let release: (r: Response) => void = () => {};
    const held = new Promise<Response>((r) => (release = r));
    const calls = stubBackend({ deletes: [() => held] });
    await openDish();
    await confirmDelete();
    expect(btn("Mentés")).toBeDisabled();
    expect(btn("Igen, törlöm")).toBeDisabled();
    expect(btn("Mégse")).toBeDisabled();
    await userEvent.click(btn("Igen, törlöm"));
    expect(deletes(calls)).toHaveLength(1);
    await act(async () => release(inUse(["2026-12-10"])));
    expect(await within(saveBar()).findByRole("alert")).toHaveTextContent(
      "Nem törölhető, mert be van tervezve: dec. 10. Előbb vedd ki a tervből.",
    );
    expect(btn("Mentés")).toBeEnabled();
    expect(btn("Törlés")).toBeEnabled();
  });

  it("disables Törlés while a save runs", async () => {
    stubBackend({ holdPut: true });
    await openDish();
    await userEvent.click(btn("Mentés"));
    expect(btn("Törlés")).toBeDisabled();
    await act(async () => releasePut());
    await onList();
  });

  it("disables Igen, törlöm while a save runs from an open confirmation", async () => {
    const calls = stubBackend({ holdPut: true });
    await openDish();
    await userEvent.click(btn("Törlés"));
    await userEvent.click(btn("Mentés"));
    expect(btn("Igen, törlöm")).toBeDisabled();
    await userEvent.click(btn("Igen, törlöm"));
    expect(deletes(calls)).toEqual([]);
    await act(async () => releasePut());
    await onList();
    expect(deletes(calls)).toEqual([]);
  });
});

describe("DishEditPage delete: other errors", () => {
  it("shows the generic message for a server error, closes the confirmation and keeps the dish", async () => {
    stubBackend({ deletes: [() => json({ detail: "boom" }, 500)] });
    await openDish();
    await confirmDelete();
    expect(await within(saveBar()).findByRole("alert")).toHaveTextContent("A kérés nem sikerült (500).");
    expect(within(saveBar()).queryByText("Biztosan törlöd?")).toBeNull();
    expect(btn("Törlés")).toBeEnabled();
    expect(screen.getByRole("textbox", { name: "Név" })).toHaveValue("Gulyás");
  });

  it("says the server can't be reached when the request fails", async () => {
    stubBackend({
      deletes: [
        () => {
          throw new TypeError("Failed to fetch");
        },
      ],
    });
    await openDish();
    await confirmDelete();
    expect(await within(saveBar()).findByRole("alert")).toHaveTextContent("A szerver nem érhető el.");
    expect(btn("Törlés")).toBeEnabled();
  });

  it("shows the generic message for a 409 that is not dish_in_use", async () => {
    stubBackend({ deletes: [() => json({ detail: { code: "something_else" } }, 409)] });
    await openDish();
    await confirmDelete();
    expect(await within(saveBar()).findByRole("alert")).toHaveTextContent("A kérés nem sikerült (409).");
  });
});
