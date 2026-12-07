"""The Postgres schema built by supabase/migrations/. See docs/milestones/05-database/01-local-supabase-and-migrations.md."""

import pytest

from tests import postgres

MIGRATIONS_DIR = postgres.REPO_ROOT / "supabase" / "migrations"

TABLES = {"recipes", "recipe_meals", "ingredients", "meals", "team", "plan_slots", "plan_entries", "plan_history"}

# table -> column -> (data_type, nullable)
COLUMNS = {
    "recipes": {
        "id": ("bigint", False),
        "title": ("text", False),
        "servings": ("integer", False),
        "steps_json": ("jsonb", False),
        "notes": ("text", False),
        "updated_at": ("timestamp with time zone", False),
        "side": ("text", False),
    },
    "recipe_meals": {
        "recipe_id": ("bigint", False),
        "position": ("integer", False),
        "meal_id": ("text", False),
    },
    "ingredients": {
        "id": ("bigint", False),
        "recipe_id": ("bigint", False),
        "position": ("integer", False),
        "name": ("text", False),
        "amount": ("double precision", True),
        "unit": ("text", True),
        "source": ("text", False),
        "kifli_product_json": ("jsonb", True),
    },
    "meals": {
        "id": ("text", False),
        "position": ("integer", False),
        "name": ("text", False),
    },
    "team": {
        "id": ("text", False),
        "position": ("integer", False),
        "name": ("text", False),
    },
    "plan_slots": {
        "date": ("date", False),
        "meal_id": ("text", False),
        "not_cooking": ("boolean", False),
    },
    "plan_entries": {
        "id": ("bigint", False),
        "date": ("date", False),
        "meal_id": ("text", False),
        "position": ("integer", False),
        "leftover": ("boolean", False),
        "recipe_id": ("bigint", True),
        "servings": ("integer", True),
        "cook": ("text", True),
        "ingredients_json": ("jsonb", True),
        "ordered": ("boolean", False),
    },
    "plan_history": {
        "id": ("bigint", False),
        "date": ("date", False),
        "meal_name": ("text", False),
        "not_cooking": ("boolean", False),
        "entries_json": ("jsonb", False),
    },
}

IDENTITY_COLUMNS = {("recipes", "id"), ("ingredients", "id"), ("plan_entries", "id"), ("plan_history", "id")}
DEFAULTED_COLUMNS = {("recipes", "side"), ("plan_slots", "not_cooking"), ("plan_entries", "ordered")}

PRIMARY_KEYS = {
    "recipes": ["id"],
    "recipe_meals": ["recipe_id", "meal_id"],
    "ingredients": ["id"],
    "meals": ["id"],
    "team": ["id"],
    "plan_slots": ["date", "meal_id"],
    "plan_entries": ["id"],
    "plan_history": ["id"],
}

# (table, columns, referenced table, referenced columns), all ON DELETE CASCADE
FOREIGN_KEYS = {
    ("recipe_meals", ("recipe_id",), "recipes", ("id",)),
    ("ingredients", ("recipe_id",), "recipes", ("id",)),
    ("plan_entries", ("recipe_id",), "recipes", ("id",)),
    ("plan_entries", ("date", "meal_id"), "plan_slots", ("date", "meal_id")),
}

# index name -> (table, columns); the indexes besides primary keys
INDEXES = {
    "ingredients_recipe": ("ingredients", ["recipe_id", "position"]),
    "plan_entries_slot": ("plan_entries", ["date", "meal_id", "position"]),
}


def _connect(url):
    return postgres.connect(url)


def _count(conn, table: str) -> int:
    from psycopg import sql

    return conn.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(table))).fetchone()[0]  # nosemgrep


def _schema_snapshot(conn) -> dict:
    """Everything about the public schema these tests care about, in comparable form."""
    return {
        "columns": conn.execute(
            "SELECT table_name, column_name, data_type, is_nullable, column_default, is_identity,"
            " identity_generation FROM information_schema.columns WHERE table_schema = 'public'"
            " ORDER BY table_name, column_name"
        ).fetchall(),
        "constraints": conn.execute(
            "SELECT c.conrelid::regclass::text, c.conname, pg_get_constraintdef(c.oid) FROM pg_constraint c"
            " JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' ORDER BY 1, 2"
        ).fetchall(),
        "indexes": conn.execute(
            "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2"
        ).fetchall(),
        "rls": conn.execute(
            "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c"
            " JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'"
            " ORDER BY 1"
        ).fetchall(),
        "policies": conn.execute("SELECT tablename, policyname FROM pg_policies ORDER BY 1, 2").fetchall(),
        "migrations": conn.execute(
            "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version"
        ).fetchall(),
    }


def _insert_recipe(conn, title="Gulyás") -> int:
    return conn.execute(
        "INSERT INTO recipes (title, servings, steps_json, notes, updated_at)"
        " VALUES (%s, 4, '[\"Főzd meg\"]', '', now()) RETURNING id",
        (title,),
    ).fetchone()[0]


# --- The schema -------------------------------------------------------------


def test_migrations_create_exactly_the_app_tables(pg_url):
    with _connect(pg_url) as conn:
        tables = {r[0] for r in conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}
        views = conn.execute("SELECT viewname FROM pg_views WHERE schemaname = 'public'").fetchall()
    assert tables == TABLES
    assert views == []


def test_columns_types_and_nullability(pg_url):
    with _connect(pg_url) as conn:
        rows = conn.execute(
            "SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns"
            " WHERE table_schema = 'public'"
        ).fetchall()
    actual: dict[str, dict[str, tuple[str, bool]]] = {}
    for table, column, data_type, nullable in rows:
        actual.setdefault(table, {})[column] = (data_type, nullable == "YES")
    assert actual == COLUMNS


def test_identity_columns_are_generated_by_default(pg_url):
    with _connect(pg_url) as conn:
        rows = conn.execute(
            "SELECT table_name, column_name, identity_generation FROM information_schema.columns"
            " WHERE table_schema = 'public' AND is_identity = 'YES'"
        ).fetchall()
    assert {(t, c) for t, c, _ in rows} == IDENTITY_COLUMNS
    assert {g for _, _, g in rows} == {"BY DEFAULT"}


def test_only_side_not_cooking_and_ordered_have_defaults(pg_url):
    with _connect(pg_url) as conn:
        rows = conn.execute(
            "SELECT table_name, column_name FROM information_schema.columns"
            " WHERE table_schema = 'public' AND column_default IS NOT NULL AND is_identity = 'NO'"
        ).fetchall()
    assert set(rows) == DEFAULTED_COLUMNS


def test_primary_keys(pg_url):
    with _connect(pg_url) as conn:
        rows = conn.execute(
            "SELECT t.relname, array_agg(a.attname::text ORDER BY k.ord) FROM pg_constraint c"
            " JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace"
            " CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)"
            " JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum"
            " WHERE n.nspname = 'public' AND c.contype = 'p' GROUP BY t.relname"
        ).fetchall()
    assert dict(rows) == PRIMARY_KEYS


def test_foreign_keys_cascade_on_delete(pg_url):
    with _connect(pg_url) as conn:
        rows = conn.execute(
            "SELECT t.relname, f.relname, c.confdeltype,"
            " (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(n, ord)"
            "  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n),"
            " (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY AS k(n, ord)"
            "  JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n)"
            " FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_class f ON f.oid = c.confrelid"
            " JOIN pg_namespace n ON n.oid = t.relnamespace WHERE n.nspname = 'public' AND c.contype = 'f'"
        ).fetchall()
    assert {(t, tuple(cols), f, tuple(fcols)) for t, f, _, cols, fcols in rows} == FOREIGN_KEYS
    assert {deltype for _, _, deltype, _, _ in rows} == {"c"}


def test_indexes(pg_url):
    with _connect(pg_url) as conn:
        rows = conn.execute(
            "SELECT i.relname, t.relname, array_agg(a.attname::text ORDER BY k.ord) FROM pg_index x"
            " JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class t ON t.oid = x.indrelid"
            " JOIN pg_namespace n ON n.oid = t.relnamespace"
            " CROSS JOIN LATERAL unnest(x.indkey) WITH ORDINALITY AS k(attnum, ord)"
            " JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum"
            " WHERE n.nspname = 'public' AND NOT x.indisprimary GROUP BY i.relname, t.relname"
        ).fetchall()
    assert {name: (table, cols) for name, table, cols in rows} == INDEXES


def test_migration_history_lists_every_migration_file(pg_url):
    files = sorted(p.name.split("_", 1)[0] for p in MIGRATIONS_DIR.glob("*.sql"))
    assert files, "no migration files in supabase/migrations/"
    with _connect(pg_url) as conn:
        versions = [r[0] for r in conn.execute(
            "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version")]
    assert versions == files


# --- Behaviour the app relies on ---------------------------------------------


def test_defaults(pg_url):
    with _connect(pg_url) as conn:
        recipe = _insert_recipe(conn)
        conn.execute("INSERT INTO plan_slots (date, meal_id) VALUES ('2026-12-07', 'ebed')")
        conn.execute(
            "INSERT INTO plan_entries (date, meal_id, position, leftover, recipe_id)"
            " VALUES ('2026-12-07', 'ebed', 0, false, %s)",
            (recipe,),
        )
        assert conn.execute("SELECT side FROM recipes").fetchone()[0] == "none"
        assert conn.execute("SELECT not_cooking FROM plan_slots").fetchone()[0] is False
        assert conn.execute("SELECT ordered FROM plan_entries").fetchone()[0] is False


def test_deleting_a_recipe_removes_its_ingredients_meals_and_placements(pg_url):
    with _connect(pg_url) as conn:
        recipe = _insert_recipe(conn)
        other = _insert_recipe(conn, "Pörkölt")
        conn.execute(
            "INSERT INTO ingredients (recipe_id, position, name, source) VALUES (%s, 0, 'hagyma', 'home'),"
            " (%s, 0, 'hús', 'home')",
            (recipe, other),
        )
        conn.execute("INSERT INTO recipe_meals (recipe_id, position, meal_id) VALUES (%s, 0, 'ebed')", (recipe,))
        conn.execute("INSERT INTO plan_slots (date, meal_id) VALUES ('2026-12-07', 'ebed')")
        conn.execute(
            "INSERT INTO plan_entries (date, meal_id, position, leftover, recipe_id)"
            " VALUES ('2026-12-07', 'ebed', 0, false, %s), ('2026-12-07', 'ebed', 1, false, %s)",
            (recipe, other),
        )
        conn.execute("DELETE FROM recipes WHERE id = %s", (recipe,))
        assert conn.execute("SELECT recipe_id FROM ingredients").fetchall() == [(other,)]
        assert conn.execute("SELECT count(*) FROM recipe_meals").fetchone()[0] == 0
        assert conn.execute("SELECT recipe_id FROM plan_entries").fetchall() == [(other,)]


def test_deleting_a_slot_removes_its_entries(pg_url):
    with _connect(pg_url) as conn:
        conn.execute("INSERT INTO plan_slots (date, meal_id) VALUES ('2026-12-07', 'ebed'), ('2026-12-08', 'ebed')")
        conn.execute(
            "INSERT INTO plan_entries (date, meal_id, position, leftover)"
            " VALUES ('2026-12-07', 'ebed', 0, true), ('2026-12-08', 'ebed', 0, true)"
        )
        conn.execute("DELETE FROM plan_slots WHERE date = '2026-12-07'")
        assert conn.execute("SELECT date::text FROM plan_entries").fetchall() == [("2026-12-08",)]


def test_an_entry_needs_its_slot(pg_url):
    import psycopg

    with _connect(pg_url) as conn:
        with pytest.raises(psycopg.errors.ForeignKeyViolation):
            conn.execute(
                "INSERT INTO plan_entries (date, meal_id, position, leftover) VALUES ('2026-12-07', 'ebed', 0, true)"
            )


def test_a_recipe_lists_a_meal_once(pg_url):
    import psycopg

    with _connect(pg_url) as conn:
        recipe = _insert_recipe(conn)
        conn.execute("INSERT INTO recipe_meals (recipe_id, position, meal_id) VALUES (%s, 0, 'ebed')", (recipe,))
        with pytest.raises(psycopg.errors.UniqueViolation):
            conn.execute("INSERT INTO recipe_meals (recipe_id, position, meal_id) VALUES (%s, 1, 'ebed')", (recipe,))


# --- Row level security ------------------------------------------------------


def test_every_table_has_row_level_security_on_and_no_policies(pg_url):
    with _connect(pg_url) as conn:
        rls = conn.execute(
            "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c"
            " JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')"
        ).fetchall()
        policies = conn.execute("SELECT tablename, policyname FROM pg_policies").fetchall()
    assert {name for name, _, _ in rls} == TABLES
    assert all(on for _, on, _ in rls), rls
    # Not forced: the backend connects as the tables' owner, which RLS does not restrict.
    assert not any(forced for _, _, forced in rls), rls
    assert policies == []


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_supabase_api_roles_read_and_write_nothing_even_when_granted(pg_fresh_url, role):
    """Supabase's hosted default grants the API roles every privilege on new tables; RLS must still stop them."""
    import psycopg
    from psycopg import sql

    with _connect(pg_fresh_url) as conn:
        recipe = _insert_recipe(conn)
        conn.execute("INSERT INTO meals (id, position, name) VALUES ('ebed', 0, 'Ebéd')")
        conn.execute(sql.SQL("GRANT ALL ON ALL TABLES IN SCHEMA public TO {}").format(sql.Identifier(role)))  # nosemgrep
        conn.execute(sql.SQL("SET ROLE {}").format(sql.Identifier(role)))  # nosemgrep
        for table in sorted(TABLES):
            assert _count(conn, table) == 0, table
        assert conn.execute("UPDATE recipes SET title = 'x' WHERE id = %s", (recipe,)).rowcount == 0
        assert conn.execute("DELETE FROM meals").rowcount == 0
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("INSERT INTO team (id, position, name) VALUES ('me', 0, 'Én')")
        conn.execute("RESET ROLE")
        assert conn.execute("SELECT title FROM recipes").fetchall() == [("Gulyás",)]
        assert conn.execute("SELECT count(*) FROM meals").fetchone()[0] == 1


# --- The migrate command -----------------------------------------------------


def test_running_the_migrations_again_changes_nothing(pg_fresh_url):
    with _connect(pg_fresh_url) as conn:
        _insert_recipe(conn)
        before = _schema_snapshot(conn)
    postgres.run_migrations(pg_fresh_url)
    with _connect(pg_fresh_url) as conn:
        after = _schema_snapshot(conn)
        titles = conn.execute("SELECT title FROM recipes").fetchall()
    assert after == before
    assert titles == [("Gulyás",)]


# --- Test isolation ----------------------------------------------------------
# Two tests doing the same thing: each passes only if it starts from empty tables and restarted
# identities, whichever runs first.


@pytest.mark.parametrize("run", [1, 2])
def test_each_test_starts_from_empty_tables(pg_url, run):
    with _connect(pg_url) as conn:
        for table in sorted(TABLES):
            assert _count(conn, table) == 0, table
        assert _insert_recipe(conn) == 1
        conn.execute("INSERT INTO meals (id, position, name) VALUES ('ebed', 0, 'Ebéd')")


def test_a_fresh_database_is_migrated_and_separate(pg_url, pg_fresh_url):
    assert pg_fresh_url != pg_url
    with _connect(pg_url) as conn:
        _insert_recipe(conn)
    with _connect(pg_fresh_url) as conn:
        tables = {r[0] for r in conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}
        assert tables == TABLES
        assert conn.execute("SELECT count(*) FROM recipes").fetchone()[0] == 0
