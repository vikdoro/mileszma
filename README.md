# Mi lesz ma?

A personal meal planner. Pick a range of days, put saved dishes into each day's meals, and the app works out what to buy and fills your [Kifli](https://www.kifli.hu) cart (with the Kifli integration turned on).

The UI is Hungarian only. The app is single-user and runs on localhost; the only login is Kifli's OAuth.

## Stack

- `backend/`: FastAPI and SQLite, managed with [uv](https://docs.astral.sh/uv/). It talks to Kifli through its MCP server.
- `frontend/`: Vite, React, TypeScript and Tailwind. The browser never talks to Kifli directly.
- `prototypes/meal-plan/`: a static HTML prototype of the planner, kept as the UI reference.

## Running locally

Requirements: Node 22 and uv (Python 3.12 or newer).

```sh
# backend, on :8000
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000

# frontend, on :5173 (proxies /api to :8000)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The app starts with Kifli off. To turn it on, run the backend like this instead:

```sh
cd backend
KIFLI_ENABLED=1 uv run uvicorn app.main:app --reload --port 8000
```

With Kifli on, connect your account from the app to order; tokens are stored in `backend/data/kifli_auth.json`.

Environment variables (all optional):

| Variable | Default | Purpose |
|---|---|---|
| `KIFLI_ENABLED` | off (unset); on with `1` or `true`, any case | Turns the Kifli integration on: product links, shopping and the cart |
| `KIFLI_APP_DB` | `backend/data/app.db` | SQLite database path |
| `FRONTEND_URL` | `http://localhost:5173` | Where the Kifli OAuth callback redirects |
| `KIFLI_API_PROXY` | `http://localhost:8000` | Backend the Vite dev server proxies `/api` to |

`backend/data/` is gitignored.

## Tests

```sh
cd backend && uv run pytest
cd frontend && npx vitest run && npm run build
```

CI (`.github/workflows/ci.yml`) runs both on every push to `main` and every pull request, plus gitleaks and semgrep.

## Docs

- [`docs/plan.md`](docs/plan.md): the project plan and its milestones
- [`docs/milestones/`](docs/milestones): the specs for each feature, by milestone
- [`docs/recipe-cart-app.md`](docs/recipe-cart-app.md): reference for the backend (units, pack maths, the Kifli gateway, the API)
- [`docs/hungarian-ui.md`](docs/hungarian-ui.md): UI language and formatting rules
- [`docs/backlog.md`](docs/backlog.md): ideas for later
