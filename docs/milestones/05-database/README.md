# Milestone 5: Database — features

Source: `docs/plan.md`, milestone 5. Current storage: `backend/app/db.py`.

Nothing changes on screen in this milestone, and no feature touches `frontend/`. Nothing connects to the real Kifli server; Kifli stays faked in tests.

## 1. Local Supabase and migrations

Status: done

The Supabase CLI starts a local Postgres, and SQL migrations in `supabase/migrations/` bring an empty database to today's schema, while the app itself still runs on SQLite.

Done when:
- After the start command, the migrate command turns an empty database into one with every table and index the app uses today, and running it again changes nothing.
- Every table has row level security on and no policies, so Supabase's own API can read nothing.
- Backend tests that need Postgres get an isolated, migrated database each, locally and in CI.
- The README says how to start the database and run the migrations.

Depends on: none.

## 2. The app on Postgres

Status: done

All app data is read from and written to the database named by `DATABASE_URL`, and SQLite storage, its `CREATE TABLE` script, its column checks and `KIFLI_APP_DB` are removed.

Done when:
- The existing backend tests pass against Postgres, each isolated from the others, locally and in CI; the tests that only upgrade old SQLite files are removed.
- Data saved through the API is still there after the app restarts.
- The README and `docs/recipe-cart-app.md` describe Postgres and `DATABASE_URL` instead of SQLite.

Depends on: 1.

## 3. Households

Status: todo

A migration adds households and puts one on every dish, plan slot, plan history row, meal and team entry, and every query stays within the current household, which the backend resolves in one place.

Done when:
- For every endpoint that reads or writes app data, a test with two households shows that one can neither read nor change the other's, including by sending the other's dish id.
- Two households can hold the same meal and team ids, and removing a meal, team member or dish in one leaves the other's plan and history untouched.
- A new household starts with the five default meals and the default team, and rows that existed before the migration belong to the fixed household.

Depends on: 2.

## 4. Import of the SQLite data

Status: todo

A one-off command copies an `app.db` file into Postgres as one household.

Done when:
- After importing a sample `app.db`, the API returns the same dishes, plan, meals and team, the plan history is there too, and creating a new dish still works.
- The import also works when another household already has dishes, and it leaves the SQLite file unchanged.
- It refuses a household that already has dishes or a plan, and a failed import leaves nothing behind; the README says how to run it.

Depends on: 3.

## Live check

Done by hand after the last feature:

- The real `backend/data/app.db` is imported, and the app shows the same dishes, plan, meals and team as before.
- The frontend tests and build pass.
