# Project plan: meal planner with Kifli ordering

This plan replaces the Goal of `docs/recipe-cart-app.md`. That document stays as the reference for how the existing backend behaves (units, recipe validation, pack maths, the Kifli gateway). `docs/hungarian-ui.md` still applies in full.

## What the app is

A personal web app for planning what the household eats and cooks over the coming days. You pick a range of days, and for each day and each meal you choose dishes from your saved ones. From that plan the app works out what to buy and puts it in your Kifli cart.

The order of work follows the order of value: the planner is useful on its own from the first milestone, ingredients make the dishes real, and Kifli ordering closes the loop.

## Principles

- **Planner first.** The home screen is the meal plan, not the recipe list.
- **Hungarian only**, as specified in `docs/hungarian-ui.md`.
- **Responsive.** Every screen has a deliberate layout at phone width (about 390px) and on desktop.
- **Local and single user through milestone 4, hosted with accounts from milestone 5 on.** Milestones 1 to 4 were built with no app accounts, running on localhost, with Kifli OAuth as the only login. Milestones 5 to 7 turn that into a hosted app where each account signs in with Google and sees only its own household's data.
- **A household owns the data, not a user.** Dishes, the plan, meals and the team belong to a household. An account belongs to exactly one household.
- **The prototype is the UI reference.** `prototypes/meal-plan/index.html` shows the agreed planner interface and interactions. The real app follows it unless a spec says otherwise. Its data is hardcoded and its code is not to be reused.
- **Keep the stack.** FastAPI in `backend/`, Vite, React and Tailwind in `frontend/`. The database is SQLite through milestone 4 and Postgres, on Supabase, from milestone 5. The browser never talks to Kifli directly.

## Words used in this plan

| Term | Hungarian UI | Meaning |
|---|---|---|
| Dish | étel | Called "étel", not "recept", in the UI, and the list is "Ételek". A saved thing you can cook or eat: a name, a default number of servings, optionally the meals it suits, ingredients and steps. It is the existing `recipe` record, extended. A side such as couscous is just another dish. |
| Meal | étkezés | A named eating occasion in the day. The list is configurable; the default is five: Reggeli, Tízórai, Ebéd, Uzsonna, Vacsora. |
| Slot | — | One meal on one date. |
| Placement | — | One dish put into one slot. A slot holds any number of placements. |
| Not cooking | Nem főzök / Nem főzünk | A slot marked as handled without cooking (eating out, skipping). It counts as planned and adds nothing to the shop. |
| Leftovers | maradék | An entry in a slot saying you eat leftovers, optionally naming which dish. It counts as planned and adds nothing to the shop. |
| Team | csapat | The people who cook: a list of names the user types in. The first one is the main user. |

## Data model the plan assumes

Settled in the prototype; specs give the exact fields.

- **Dish**: `title`, `servings` (the default, saved with the dish; not linked to the size of the team), `meals` (which meals it suits; may be empty, and then it is offered for every meal), `side` (one of: none, "is a side", "needs a side"), `ingredients`, `steps`, `notes`.
- **Meals setting**: ordered list of `{id, name}`.
- **Team setting**: ordered list of `{id, name}`, at least one.
- **Slot**: keyed by date and meal id. Either "not cooking", or a list of entries. An entry is a placement or a leftovers entry, and a slot can mix them (leftover gulyás plus a fresh salad).
- **Leftovers entry**: `leftover: true` and an optional `dish`. It has no servings, cook or ingredients. When it names a dish, that dish counts as having featured on that day for suggestions.
- **Placement**: `dish`, plus optional overrides for that one occasion:
  - `servings`, stored only when it differs from the dish default;
  - `cook`, stored only when it is not the main user;
  - `ingredients`, a replacement ingredient list for this occasion (milestone 2).
- The plan has no separate history. Past days are simply slots with earlier dates.

## What exists today

| Area | State | Used by |
|---|---|---|
| Recipe storage and CRUD API (`backend/app/db.py`, `main.py`) | Built, tested | Milestone 1 extends it into dishes |
| Units and pack-size parsing (`units.py`) | Built, tested | Milestones 2 and 3 |
| Shopping plan maths (`planner.py`) | Built, tested; input is a hand-picked list of recipes and servings | Milestone 3 feeds it from the meal plan |
| Kifli gateway: search, product details, cart, checkout link, OAuth (`backend/app/kifli/`) | Built, tested against fakes, checked live on 2026-11-15 | Milestones 2 and 3 |
| Frontend: recipe list, recipe editor with Kifli product search, shopping page | Built; not designed for phones; no notion of days or meals | Reworked in milestones 1 to 3 |

Before milestone 1 can be run:

- The folder is not a git repository. `/milestone-run` needs one.
- The frontend tests don't start: `frontend/node_modules` holds the x64 rollup binary on an arm64 machine. Reinstall the dependencies.

## Milestone 1: Meal planner

**Goal.** Plan the meals for a chosen number of days, on phone and desktop, with the plan saved in the app. Useful on its own, with no Kifli connection.

**In scope**

- **Plan view** as in the prototype: one card per day, one row per meal, real dates with weekday names, "Ma" and "Holnap" labels, today highlighted. Cards sit side by side on wide screens and in one column on a phone.
- **Date range**: a start date and an end date, presets of 3, 5, 7 and 14 days, and a "from today" button. Default is five days from today. Earlier dates can be opened and edited like any other.
- **Meals setting**: rename, add, remove and reorder meals. Starts with the five defaults.
- **Slots hold any number of dishes.** Add from a picker with search; remove from the dish's own panel.
- **Not cooking**: mark and unmark a slot. The label is "Nem főzök" with one person in the team and "Nem főzünk" with more.
- **Leftovers**: add "eating leftovers" to a slot, optionally choosing which dish. When a dish is chosen, the picker offers the ones planned in the previous few days first. The entry is shown differently from a cooked dish.
- **Servings**: each placement uses the dish's default servings and can override it for that occasion. The override shows on the dish chip.
- **Team setting and cook**: a list of names. With more than one person, a placement can say who cooks it; the default is the main user and only a different cook is shown.
- **Suggestions**: the picker opens with a few dishes that suit the meal and whose nearest appearance, in past or already planned days, is furthest from that date. A shuffle button shows the next few. Written as one pure function so it can be replaced later.
- **Sides in suggestions**: a dish marked "is a side" (couscous, rice) is not suggested on its own. Once the slot holds a dish marked "needs a side" and no side yet, the suggestions switch to sides, ranked the same way. Sides can always be added by hand through search.
- **Dishes in this milestone**: the existing recipes become dishes. A dish gets the optional list of meals it suits and the side setting; both are editable in the existing editor. A new dish can be created from the picker with just a name, and the existing editor stays reachable for the rest.
- **Progress summary**: how many slots in the range are planned and how many different dishes.
- **Persistence**: plan, meals and team are stored in SQLite behind the backend API.
- **Navigation**: the plan is the home page; the dish list moves to its own route.

**Out of scope**

- Ingredients, Kifli search and anything about buying. The "plan shopping" button is absent or disabled.
- Overriding ingredients for one occasion.
- A cleverer suggestion engine.

**Done when**

- On a phone and on a desktop, the user can fill a five-day plan, reload the page, and find it unchanged.
- A slot can hold two dishes, can be marked not cooking, can hold a leftovers entry with or without a dish, and a placement can carry its own servings and cook.
- Sides are suggested only for a slot that holds a dish needing a side and has no side yet.
- Suggestions never offer a dish already in the slot, and with a seeded history they rank a dish last eaten ten days ago above one eaten yesterday.
- Backend and frontend test suites pass.

## Milestone 2: Dishes and ingredients

**Goal.** Give dishes their ingredients, linked to Kifli products where they are to be bought, in an editor that works on a phone. After this milestone every planned dish knows what it needs.

**In scope**

- **Dish editor rework**: title, default servings, meals it suits, ingredients, steps and notes, responsive, reached from the dish list and from a placement in the plan.
- **Ingredients**: name, amount, unit, and whether it is at home or ordered from Kifli. The existing validation rules and units stay.
- **Kifli product search inside the editor**: search by keyword, pick a product, and store its snapshot (name, price, image, pack size, stock) on the ingredient, using the existing search and product-details endpoints. Changing or removing the linked product.
- **Kifli connection**: connect and see the connection state from where it is needed. Searching while not connected explains what to do instead of failing.
- **Ingredient override for one occasion**: from a placement, change the ingredient list for that occasion only (leave one out, change an amount, swap a product) without touching the saved dish. The placement shows that it differs.
- **Dish list**: search by name, and show at a glance which dishes still have no ingredients.
- **Delete a dish** that is used in the plan: defined behaviour rather than a broken plan.

**Out of scope**

- Working out quantities across the plan, the cart, or checkout.
- Importing recipes from URLs or from Kifli's recipe catalogue.
- Photos and tags on dishes.

**Done when**

- On a phone, the user can create a dish, add an ingredient, find it on Kifli and link it, and see the saved product on reopening.
- An ingredient override on one placement leaves the dish and its other placements unchanged.
- With Kifli not connected, the editor still saves home ingredients and tells the user how to connect.
- Test suites pass, with Kifli faked in tests.

## Milestone 3: Kifli order

**Goal.** Turn a range of the meal plan into a Kifli cart: what to buy, how many packs, what is left over, then a checkout link.

**In scope**

- **Shopping plan from the meal plan**: choose the days to shop for (default: from today to the end of the visible range). Every placement in those days contributes its ingredients, scaled by its servings and using its ingredient override when it has one. Slots marked not cooking and leftovers entries contribute nothing.
- **Reuse of the existing maths**: grouping by Kifli product, pack counts, leftovers, warnings for unknown pack size, unit mismatch and out of stock, and the at-home list, as specified in `docs/recipe-cart-app.md`.
- **Review screen**, responsive: per product the amount needed, the packs, the leftover and the cost; which dishes and days use it; a pack-count override; the total; the list of things expected at home.
- **Dishes without ingredients** in the chosen days are listed, so nothing is silently missing from the shop.
- **Fresh prices and stock** at review time.
- **Add to cart and checkout link**, as today.
- **Remember what was ordered**: placements included in an order are marked, and the next shopping plan leaves them out by default, so planning in rolling windows doesn't buy the same thing twice.

**Out of scope**

- Checkout, delivery slots or payment inside the app.
- Removing or changing items already in the Kifli cart.
- A pantry, or carrying leftovers into the next shop. Leftovers are only reported.
- Converting between mass, volume and pieces.

**Done when**

- A plan with the same dish on two days and a servings override produces the right summed quantities and pack counts.
- A not-cooking slot, a leftovers entry and an already ordered placement add nothing.
- The user can go from the plan to a filled Kifli cart and a working checkout link, on a phone.
- Test suites pass, with Kifli faked in tests.

## Milestone 4: Kifli switch

**Goal.** One switch turns the whole Kifli integration on or off, and it is off unless set. With it off the app is a complete meal planner with dishes and their ingredients, and nothing on screen mentions Kifli. With it on the app behaves as it does after milestone 3. This is the first step towards deploying the app somewhere other than localhost.

**In scope**

- **The switch**: one backend environment variable, `KIFLI_ENABLED`, off by default. It is set where the app runs, not in the UI, so a visitor to a deployed copy cannot turn it on. The frontend reads the state from the backend once, on load.
- **Backend with Kifli off**: the Kifli endpoints (status, search, product details, login, callback) and the cart endpoint answer 404, and the app starts without creating the Kifli gateway or touching `kifli_auth.json`.
- **Dish editor with Kifli off**: an ingredient is a name, an amount and a unit. No `Otthon` / `Kifli` choice, no product search, no product card, no connect prompt.
- **Plan and navigation with Kifli off**: no `Bevásárlás` menu entry, no `Bevásárlás tervezése` button, no ordered markers, no connection badge on the dish list. Opening the shopping route by hand leads back to the plan.
- **Nothing is lost while it is off**: linked Kifli products and ordered markers stay in the database. A dish that has linked products can be opened and saved with Kifli off and keeps them, and they show again when Kifli is turned on.
- **With Kifli on**: everything from milestones 2 and 3 works as before, and ingredients are linked to real Kifli products. Ingredients added while it was off appear as `Otthon`, ready to be linked.
- **README**: the variable, its default, and how to run locally with Kifli on.

**Out of scope**

- The deployment itself: hosting, a login for the app, backups. It stays in `docs/backlog.md` and comes after this milestone.
- A shopping list without Kifli (summing the plan's ingredients into a plain list).
- Changing the switch from the UI, or per user.
- Removing Kifli data from the database when the switch is off.

**Done when**

- Started with no environment variables, the app shows no Kifli wording or controls on any page, on a phone and on a desktop, and the user can still plan meals and save dishes with ingredients.
- With Kifli off, every Kifli endpoint and the cart endpoint answer 404, and nothing calls the gateway.
- A dish with a linked product, saved with Kifli off and reopened with Kifli on, still has the product.
- With `KIFLI_ENABLED` on, the milestone 3 flow from the plan to a filled cart still works.
- Test suites pass in both states, with Kifli faked in tests.

## Milestone 5: Database

**Goal.** Move the app's data from SQLite to Postgres and make every piece of it belong to a household. Nothing changes on screen. After this milestone the data layer is ready for more than one account, and that is proven by tests before any login exists.

**In scope**

- **Postgres** replaces SQLite for all app data, configured through one `DATABASE_URL` environment variable. The database is Supabase's, used as plain Postgres: the backend is its only client, and Supabase's own API can read nothing.
- **Versioned migrations**, SQL files run by the Supabase CLI, replace the `CREATE TABLE IF NOT EXISTS` script and the column checks in `db.py`. The schema is created and changed only through them.
- **Households**: a household record, and a household on every dish, plan slot, plan history row, meal and team entry. Every query reads and writes within one household. Meal and team ids need only be unique within a household.
- **One fixed household for now**: the backend resolves "the current household" in one place, which milestone 6 replaces with the signed-in account's household. A new household starts with the five default meals.
- **Import of the existing data**: a one-off command that copies a local `app.db` into Postgres as one household.
- **Running it locally and in CI**: one command of the Supabase CLI starts a local Postgres; the backend tests run against Postgres, each test isolated from the others, and CI does the same.
- **README**: how to start the database, run the migrations and import old data.

**Out of scope**

- Sign-in, sessions, or anything on screen about accounts.
- Kifli tokens, which stay in `kifli_auth.json` until milestone 8.
- Hosting, and a Supabase project in the cloud (milestone 7).
- Anything that connects to the real Kifli server.
- Keeping SQLite as a supported second database.

**Done when**

- The existing backend and frontend test suites pass with the backend on Postgres, locally and in CI.
- An empty database is brought to the current schema by the migrations alone.
- The existing `app.db` is imported and the app shows the same dishes, plan, meals and team as before.
- For every endpoint, a test shows that one household can neither read nor change another household's data.
- The milestone 3 flow still passes its tests, with Kifli faked.

## Milestone 6: Accounts

**Goal.** Sign in with Google, and see only your own household's data. After this milestone the app is safe to put on the internet.

**In scope**

- **Google sign-in only.** No passwords, no email links.
- **Allowed emails**: only addresses on a list may sign in. The list is a backend environment variable and starts with the owner's address alone. Anyone else gets a plain explanation, and no account or household is created for them.
- **Sessions** kept on the server and carried in a cookie that scripts cannot read. Sign out ends the session.
- **A new account gets its own household** with the default meals and an empty plan. The owner's account is attached to the household imported in milestone 5.
- **Every endpoint requires a session**, apart from sign-in and its callback. The current household comes from the session.
- **Sign-in page** in Hungarian, on phone and desktop. An expired session sends the user back to it without losing the page they were on.
- **Account menu**: who is signed in, and sign out.
- **Delete account**: removes the account and, as it is the household's only member, the household's data, after a confirmation.
- **Requests that change data are protected** against being triggered from another site.
- **Tests** run with a faked Google sign-in.

**Out of scope**

- Inviting a second person into a household.
- Other sign-in methods.
- Changing the list of allowed emails from the UI.
- Kifli per account. With `KIFLI_ENABLED` on, Kifli is still one shared connection, so it must stay off anywhere with more than one account.

**Done when**

- Signed out, every data endpoint answers 401 and the app shows the sign-in page.
- An address that is not on the list cannot sign in, and nothing is created for it.
- Two accounts each see and change only their own dishes, plan, meals and team.
- Signing out and back in shows the same plan.
- Deleting an account removes its data and leaves the other account's untouched.
- Test suites pass.

## Milestone 7: Deployment (MVP)

**Goal.** The app runs at a public address, with the data backed up. This is the MVP: a person on the allowed list can open the address, sign in and plan their meals.

**In scope**

- **Hosting**: one service that serves both the API and the built frontend, over HTTPS, with the database on Supabase. The provider of the service is chosen in this milestone.
- **Configuration through environment variables**: database, Google sign-in, session secret, allowed emails, public address. `KIFLI_ENABLED` is not set.
- **Deploys from CI** after the tests pass on `main`, running the migrations first.
- **Backups**: daily, and a restore tried once into an empty database. Supabase's free plan has no automatic backups, so this milestone picks between a paid plan and a backup job of our own.
- **Errors are logged** where they can be read after the fact, and there is a health check.
- **The owner's data** is imported into the hosted database.
- **A short privacy note** in Hungarian: what is stored, and how to delete it.
- **README**: how to deploy, restore a backup and add an allowed email.

**Out of scope**

- Kifli in the hosted app (milestone 8).
- Opening sign-up to everyone.
- A custom domain, unless it comes for free with the provider.
- A shopping list without Kifli (in `docs/backlog.md`).

**Done when**

- On a phone, at the public address, the owner signs in and finds their imported plan.
- A second address added to the list can sign in and gets an empty plan of its own.
- A merge to `main` reaches the public address without manual steps.
- A backup has been restored and checked.
- The public address shows no Kifli wording or controls.

## Milestone 8: Kifli per account

**Goal.** Each household connects its own Kifli account, so Kifli can be turned on in the hosted app. It starts by checking that Kifli's OAuth allows this.

**In scope**

- **Check Kifli's OAuth first**: find out whether Kifli accepts a redirect address that is not localhost, and record the answer under Decisions.
- **Kifli tokens per household**, stored encrypted in the database instead of `kifli_auth.json`.
- **Connecting is per account**: several people can be part way through connecting at once, and each ends up with their own connection.
- **Every Kifli call uses the caller's household's connection**: status, search, product details, cart.
- **Disconnect Kifli** from the UI.
- **`KIFLI_ENABLED` on in the hosted app.**
- **The owner's existing local connection** is not carried over; they connect again.

**Out of scope**

- Turning Kifli on or off per household.
- Anything new in the shopping flow.

**Done when**

- Two accounts connect two different Kifli accounts, and each fills only its own cart.
- An account that has not connected sees the connect prompt, never another account's products or cart.
- Disconnecting removes the stored tokens.
- The milestone 3 flow works at the public address, on a phone.
- Test suites pass, with Kifli faked in tests.

## Later

Ideas beyond these milestones are kept in `docs/backlog.md`.

## Decisions

- **Meals a dish suits**: an optional list on the dish; empty means every meal (2026-12-06).
- **Sides** are suggested only once the slot has a main without a side. This needs the three-way side setting on the dish, because a main can be saved with its side included (paprikás csirke nokedlivel) or without (2026-12-06).
- **Leftovers** are their own entry in a slot, with an optional dish, and are never shopped (2026-12-06).
- **Servings** are per dish and per occasion, with no link to the team size (2026-12-06).
- **"Étel", not "recept"**, in the UI (2026-12-06).
- **Kifli is off by default** and turned on by an environment variable on the backend, not from the UI (2026-12-07).
- **Postgres** replaces SQLite from milestone 5 (2026-12-07).
- **Supabase** provides the database and nothing else. Sign-in and sessions stay in our backend (2026-12-07).
- **A household owns the data**, and an account belongs to one household. Inviting a second person comes after the MVP (2026-12-07).
- **Sign-in is Google only** (2026-12-07).
- **Only listed emails may sign in**, and the list starts with the owner's address alone. It is set where the app runs, not in the UI (2026-12-07).
- **The MVP is milestone 7**: hosted, with accounts, Kifli off. Kifli in the hosted app follows in milestone 8 (2026-12-07).
