# Hungarian-only UI

## Goal

Make the app Hungarian only. Every user-visible label, message and number format is Hungarian. Every link to Kifli opens the Hungarian site, `https://www.kifli.hu/…`, never `/en-HU/…`. Kifli's login page is requested in Hungarian too. The app is personal, so there's no language switch.

## Non-goals

- An i18n framework, a language switcher or message catalogues. Strings are written in Hungarian in place.
- Translating recipe content or Kifli product data (product names are already Hungarian).
- Changing API field names, unit codes (`pcs` stays `pcs` in the API and database) or backend error codes (`kifli_not_connected` and the like stay machine codes). Only the frontend shows text.
- Translating the `context` strings sent to Kifli MCP tools. They're for Kifli's analytics.

## Behavior

### Document shell (`frontend/index.html`)

- `<html lang="hu">` and `<title>Mi lesz ma?</title>` (was `Receptek`; changed by milestone 1 feature 6, which also renamed "recept" to "étel" in every string below).

### Number and unit formatting (`frontend/src/lib/format.ts`)

- `formatQuantity(amount, unit)` keeps the rules from `docs/recipe-cart-app.md` but uses a **decimal comma**, and shows `pcs` as **`db`**:
  - `300 g`, `12,5 g`, `1 kg`, `1,5 kg`, `1,23 kg`, `250 ml`, `1,2 l`, `2 l`, `3 db`, `1500 db`
- `formatHuf(n)` doesn't change: `1 215 Ft`, `515 Ft`, `0 Ft`.
- New `unitLabel(unit: Unit): string` returns the display name of a unit code: `pcs` → `db`, and every other code as is (`g`, `dkg`, `kg`, `ml`, `cl`, `dl`, `l`). The editor's unit `<select>` shows `unitLabel(u)` but keeps `value={u}`.

### Kifli links

- Frontend `src/lib/kifli.ts`:
  - `KIFLI_BASE = "https://www.kifli.hu"`
  - `kifliProductUrl(productId: number): string` → `https://www.kifli.hu/<productId>`. That's Kifli's Hungarian product page, which Kifli redirects to its slug URL.
- Backend `backend/app/kifli/urls.py`, with pure functions:
  - `hungarian_kifli_url(url: str) -> str`: for a `kifli.hu` host (`www.kifli.hu` or `kifli.hu`), it removes a leading locale segment matching `/xx-YY` (for example `/en-HU`), ignoring case, and keeps the rest of the path, the query and the fragment. `https://www.kifli.hu/en-HU/` → `https://www.kifli.hu/`. Any other URL comes back unchanged, and a string that isn't a URL comes back as is.
  - `with_ui_locale(url: str, locale: str = "hu") -> str`: adds the query parameter `ui_locales=<locale>` and keeps the existing parameters. If `ui_locales` is already there, it's replaced.
- `McpKifliGateway.checkout_url()` returns `hungarian_kifli_url(extract_checkout_url(raw))`.
- In `McpKifliGateway.login_url()`, `redirect_handler` stores `with_ui_locale(url)`, so `/api/kifli/login` redirects to Kifli's authorize URL with `ui_locales=hu`.
- In the UI, every link to a Kifli page opens in a new tab: `target="_blank" rel="noreferrer"`.
  - Each `ShoppingPlanView` line has a link **"Megnézem a Kiflin"** → `kifliProductUrl(line.product_id)`.
  - The editor's chosen-product card has the same link.
  - The checkout link is `cart.checkout_url`, which the backend has already made Hungarian.

### Labels

These exact strings are pinned by tests. Use them verbatim.

`ShoppingPlanView`:

| Where | Text |
|---|---|
| Kifli section heading | `Rendelés a Kifliről` |
| Empty Kifli section | `Nincs mit rendelni.` |
| Need | `Szükséges: <qty>` |
| Leftover > 0 / = 0 / < 0 / null | `Marad: <qty>` / `Nem marad belőle` / `Hiányzik: <qty>` / nothing |
| Packs input `aria-label` | `Csomagok száma: <product name>` |
| Product link | `Megnézem a Kiflin` |
| Warning `unknown_pack_size` | `Ismeretlen kiszerelés` |
| Warning `unit_mismatch` | `A mértékegység nem illik a kiszereléshez` |
| Warning `unavailable` | `Jelenleg nem kapható` |
| Home section heading | `Otthon megvan` |
| Home item without amount | `ízlés szerint` |
| Total | `Összesen` |
| Minus / plus button `aria-label` | `Eggyel kevesebb: <product name>` / `Eggyel több: <product name>` (visible `−` / `+`) |
| After the packs input | `csomag` |
| Pack count differs from the plan's | `Javasolt: <n> csomag` |
| Line with 0 packs | `Nem kerül a kosárba.` |
| Dishes list `aria-label` | `Ételek: <product name>` |
| Dish row | `<dish>: <date>, <date>` (e.g. `Gulyásleves: dec. 8., dec. 10.`) |
| Home list `aria-label` | `Otthon megvan` |

`DishesPage` (was `RecipesPage`). The two connection badges and the `Bevásárlás` button show only with Kifli on (milestone 4 feature 2):

| Where | Text |
|---|---|
| `<h1>` | `Ételek` |
| Connected badge | `Kifli csatlakoztatva` |
| Not connected | `Kifli nincs csatlakoztatva` + link `Csatlakozás` (href `/api/kifli/login`) |
| Buttons | `Új étel`, `Bevásárlás` |
| Empty list | `Még nincs étel.` |
| Row meta | `<servings> adag · <ingredient_count> hozzávaló` |
| Search box `aria-label` / placeholder | `Étel keresése` / `Keresés név szerint…` |
| Clear button `aria-label` | `Keresés törlése` |
| Filter checkbox | `Csak hozzávaló nélküliek` |
| Count | `<n> étel`, narrowed `<shown> / <total> étel` |
| No search match | `Nincs ilyen nevű étel.` |
| Filter finds none | `Minden ételnek van hozzávalója.` |
| Row marker (`ingredient_count` 0) | `nincs hozzávaló` (replaces `0 hozzávaló` in the row meta) |

`KifliConnection` (`src/components/KifliConnection.tsx`, milestone 2 feature 4):

| Where | Text |
|---|---|
| Prompt, first line (bold) | `A Kifli nincs csatlakoztatva.` |
| Prompt, explanation | `Termékeket keresni csak akkor tudsz, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és keress újra.` |
| Prompt, link (href `/api/kifli/login`, new tab) | `Csatlakozás a Kiflihez` |
| Connected | `Kifli csatlakoztatva` |

`errorMessage(err)` in `src/api/client.ts`:

| Input | Text |
|---|---|
| `ApiError` detail `kifli_not_connected` | `A Kifli nincs csatlakoztatva. Csatlakoztasd az Ételek oldalon.` |
| `ApiError` detail `nothing_to_order` | `Nincs mit rendelni: minden tételnél 0 csomag van.` |
| `ApiError` status 422 | `Néhány mező hibás. Ellenőrizd a neveket, a mennyiségeket és a mértékegységeket.` |
| `ApiError` status 404 | `Nem található.` |
| any other `ApiError` | `A kérés nem sikerült (<status>).` |
| `TypeError` (a failed `fetch`) | `A szerver nem érhető el.` |
| any other `Error` | its `message` |
| anything else | `String(err)` |

The remaining pages aren't pinned by tests, but they must use these strings:
- **`ShoppingPage`** (milestone 3 feature 6):
  - `<h1>` `Bevásárlás`, link `Vissza a tervhez`, date labels `Első nap` / `Utolsó nap`
  - `Betöltés…`, error `A bevásárlást nem sikerült betölteni.` with `Újrapróbálom`, empty `Ezekre a napokra nincs mit venni.`
  - ordered note `<n> étel kimaradt, mert már megrendelted.` with `Ezeket is beleszámolom`; once included `A már megrendelt ételek is benne vannak.` with `Megrendeltek kihagyása`
  - the plan header link `Bevásárlás tervezése` (only with Kifli on) and the nav link `Bevásárlás` open it with the range
  - dishes without ingredients (milestone 3 feature 8, `components/DishesWithoutIngredients.tsx`): block heading `Hozzávaló nélküli ételek`, explanation `Ezekhez nincs hozzávaló, ezért nem veszünk hozzájuk semmit.`, one row per dish: the title as a link to the editor, then the days in the short form (`márc. 8., márc. 10.`)
  - cart (milestone 3 feature 9, `components/CartBar.tsx`, `components/CartDone.tsx`): sticky bar `Összesen` with the total and the button `Berakom a Kifli-kosárba` / `Kosárba rakom…`; with every line at 0 packs `Minden tételnél 0 csomag van, így nincs mit a kosárba tenni.`
  - cart result: heading `Bekerült a Kifli-kosaradba`, one item per line `<termék>: <n> csomag`, `<n> étel megjelölve megrendeltként, a következő bevásárlásból kimarad.`, link `Tovább a pénztárhoz`; without a link `A termékek a kosaradban vannak, de a pénztár linkjét nem sikerült lekérni. Nyisd meg a Kiflit, és ott fejezd be a rendelést.`
  - cart messages: not connected (the connect prompt with) `A termékeket csak akkor tudjuk a kosaradba tenni, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és nyomd meg újra a gombot.`; nothing to order `Nincs mit a kosárba tenni: ezeket a napokat közben már megrendelted, vagy nincs bennük rendelnivaló. Töltsd újra a bevásárlást.` with `Újratöltöm`; failure `Nem sikerült a kosárba tenni. Semmi nem lett megrendeltként megjelölve, nyugodtan próbáld újra.`
- **Plan dish panel** (`components/plan/DishPanel.tsx`): link `Étel szerkesztése` opens the dish in the editor (milestone 2 feature 9). Button `Hozzávalók ennél az alkalomnál` opens, in the same (wider) sheet, the override editor (milestone 2 feature 10): heading `Hozzávalók ennél az alkalomnál`, hint `Csak erre az alkalomra változik, az étel hozzávalói maradnak.`, `Betöltés…`, `Nincs hozzávaló.`, `A hozzávalókat nem sikerült betölteni.`, the ingredient rows and product search as in `DishEditPage`, `Hozzávaló hozzáadása`, buttons `Mentés ennél az alkalomnál` / `Mégse`; validation messages as in `DishEditPage`; save errors via `errorMessage`. With an override, below that button: `Módosított hozzávalók ennél az alkalomnál.` (or `Módosított hozzávalók ennél az alkalomnál: nincs hozzávaló.` for an empty override) and the button `Eredeti hozzávalók visszaállítása`, which asks `Biztosan visszaállítod? A módosított lista elvész.` with `Igen, visszaállítom` / `Mégse` (milestone 2 feature 11). Saving the override editor without a change sends nothing. For an ordered placement, above the servings: `Megrendelve a Kifliről, a következő bevásárlásból kimarad.`, `Ha az adagot vagy a hozzávalókat módosítod, újra bekerül a bevásárlásba.` and the button `Megrendelt jelölés törlése` (milestone 3 feature 10, no confirmation). Only with Kifli on (milestone 4 feature 3).
- **Plan chip marker** (`PlanPage.tsx`, milestone 2 feature 11): a dish chip of a placement with an ingredient override ends with `módosított hozzávalók`, after the servings/cook note `N adag · <cook>` if there is one. An ordered placement shows `✓ megrendelve` (the ✓ hidden from screen readers) after the note and before `módosított hozzávalók` (milestone 3 feature 10). Only with Kifli on; the marker stays stored while it's off (milestone 4 feature 3).
- **Plan URL** (milestone 2 feature 9): the range is in the query as `?tol=<első nap>&ig=<utolsó nap>`, ISO dates.
- **`DishEditPage`** (was `RecipeEditPage`):
  - Headings: `Új étel` / `Étel szerkesztése`, `Betöltés…`, link `Vissza az ételekhez` (or `Vissza a tervhez` when opened from a placement's dish panel, milestone 2 feature 9, or `Vissza a bevásárláshoz` when opened from the shopping page's dishes without ingredients, milestone 3 feature 8), fields `Név`, `Adag`, `Hozzávaló hozzáadása`, `Elkészítés (soronként egy lépés)`, `Megjegyzés`.
  - Section headings (`h2`): `Alapadatok`, `Étkezések és köret`, `Hozzávalók`, `Elkészítés és megjegyzés`.
  - The page error and `Mentés` / `Törlés` sit in a bar fixed to the bottom of the screen.
  - Buttons: `Mentés`, `Törlés`, delete confirmation `Biztosan törlöd?` with `Igen, törlöm` / `Mégse`.
  - Dish used on an active day (milestone 2 feature 8, `dishInUseText` in `src/lib/dishDelete.ts`): `Nem törölhető, mert be van tervezve: <dates> Előbb vedd ki a tervből.` The dates are written as in the meals sheet (`blockedText`): at most three, `dec. 10., dec. 12.`, then `és még <n> napon.` for the rest. Other delete errors use `errorMessage` (below).
  - Ingredient row strings live in `components/ingredients/IngredientRow.tsx` (product search and card in `ProductPicker.tsx` / `ProductCard.tsx` beside it).
  - Ingredient row, placeholders and labels: placeholders `Mennyiség` and `Hozzávaló`; `aria-label`s `Mennyiség: <label>`, `Mértékegység: <label>`, `Hozzávaló neve (<n>.)` and `Forrás: <label>` (only with Kifli on, milestone 4 feature 4).
  - Ingredient row, buttons and fallbacks: source buttons `Otthon` / `Kifli` (only with Kifli on); remove button `Eltávolítás` with `aria-label` `Eltávolítás: <label>`; the fallback label `<n>. hozzávaló`.
  - Meals it suits (milestone 1 feature 7): fieldset legend `Étkezések`, hint `Melyik étkezésekhez illik? Ha egyiket sem jelölöd be, mindegyikhez.`, one checkbox per meal labelled with the meal's name, `Minden étkezéshez illik.` when none is ticked, `Betöltés…` while loading, `Az étkezéseket nem sikerült betölteni.` on error.
  - Side (milestone 1 feature 7): fieldset legend `Köret`, radios `Egyik sem` / `Ez egy köret` / `Köret kell mellé`.
  - Only with Kifli on (milestone 4 feature 4): Product search: placeholder `Keresés a Kiflin, pl. joghurt`, `aria-label` `Kifli keresés: <label>`, button `Keresés`, `Nincs találat.`. The linked product card is a group with `aria-label` `Kifli termék: <label>` (name, price, pack size, `Megnézem a Kiflin`; no description) with the buttons `Másik termék` (opens the search and keeps the product) and `Termék eltávolítása`; the search has a cancel button `Mégse` with `aria-label` `Mégse: <label>` while a product is linked. An out-of-stock product shows `Jelenleg nem kapható` on its own, on the card and in the results. The pack size is Kifli's own text, falling back to the parsed pack (`330 g`). The search area shows the `KifliConnection` prompt (above) as soon as the status says not connected, and after a 409 `kifli_not_connected` from a search or a product pick (instead of a red error); it re-checks the status when the window regains focus.
  - Validation messages:
    - `Adj nevet az ételnek.`
    - `Az adagszám legalább 1 legyen.`
    - `Minden hozzávalónak kell név.`
    - `<name>: a mennyiség legyen 0-nál nagyobb.`
    - `<name>: válassz mértékegységet.`
    - `<name>: a Kifliről rendelt hozzávalóhoz mennyiség kell.` (Kifli on)
    - `<name>: válassz Kifli terméket.` (Kifli on)
    - `<name>: adj meg mennyiséget.` (Kifli off: a linked ingredient whose amount was cleared, milestone 4 decision 4)
    - Name fallback: `Egy hozzávaló`.
- **Any string not listed:** translate it into natural, informal Hungarian (tegezés, as Kifli itself uses). No English may remain in the UI. `Kifli` and unit symbols are fine.

## Design

- Strings stay inline in their components. A string catalogue would be overkill for a single-language app.
- Unit display goes through `unitLabel` and `formatQuantity`, so `pcs` never reaches the screen and the stored data is unchanged.
- The Hungarian URL rule lives in the backend (`urls.py`), so whatever Kifli returns, the browser only ever gets Hungarian Kifli URLs. The frontend builds product URLs from the product id, which needs no locale handling.
- `ui_locales` is the standard OIDC parameter for the login page language. `identity.kifli.hu` may ignore it, which does no harm.
- Files to touch:
  - Frontend: `frontend/index.html`, `src/lib/format.ts`, `src/lib/kifli.ts` (new), `src/api/client.ts`, `src/components/ShoppingPlanView.tsx`, `src/pages/{RecipesPage,ShoppingPage,RecipeEditPage}.tsx`.
  - Backend: `backend/app/kifli/urls.py` (new), `backend/app/kifli/mcp_gateway.py`.
- Stubs already in place, raising or throwing "not implemented": `frontend/src/lib/kifli.ts`, `unitLabel` in `frontend/src/lib/format.ts`, and `backend/app/kifli/urls.py`.

## Test plan

- `frontend/src/lib/format.test.ts` (updated): decimal comma, `db`, `formatHuf` unchanged, and `unitLabel` for every unit.
- `frontend/src/lib/kifli.test.ts` (new): `kifliProductUrl`.
- `frontend/src/api/client.test.ts` (new): every `errorMessage` row.
- `frontend/src/components/ShoppingPlanView.test.tsx` (updated): the Hungarian labels, warnings, home items, total, the packs `aria-label`, and product links (href, new tab).
- `frontend/src/pages/RecipesPage.test.tsx` (new): stubs `fetch`, then checks the heading, buttons, row meta, the empty state and both badge states with the `Csatlakozás` link.
- `frontend/src/app-shell.test.ts` (new): `index.html` has `lang="hu"` and the title `Receptek`.
- `backend/tests/test_kifli_urls.py` (new): `hungarian_kifli_url` and `with_ui_locale`.
- `backend/tests/test_mcp_gateway_args.py` (extended): `checkout_url()` strips `/en-HU`.

## Acceptance criteria

- [ ] `cd backend && uv run pytest` passes.
- [ ] `cd frontend && npm test -- --run && npm run build` passes.
- [ ] `grep -rnE '"[A-Z][a-z]+ [a-z]+' frontend/src/pages frontend/src/components --include=*.tsx | grep -v test` shows no English UI strings. Check by eye, because Hungarian strings also match.
- [ ] By hand: every page reads in Hungarian. "Csatlakozás" opens the Kifli login with `ui_locales=hu` in the URL. "Megnézem a Kiflin" opens `https://www.kifli.hu/<id>` in Hungarian, and the checkout link opens the Hungarian Kifli site.
