"""Throwaway Postgres databases for tests. See docs/milestones/05-database/01-local-supabase-and-migrations.md.

Once per test session a template database is created empty and brought to the current schema by the
Supabase CLI (`supabase migration up`). From it:

- one shared database is cloned for the session; before every test that uses it, every table in its
  `public` schema is emptied and its identities restarted, and the fixed household the migrations
  seed is put back (fast: a few milliseconds);
- a test that changes the schema, grants or migration history asks for a database of its own instead,
  cloned from the template and dropped afterwards (slow: about a quarter of a second).
"""

import os
import subprocess
import uuid
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

# The local Supabase database started by `supabase start` (supabase/config.jsonc, db.port).
ADMIN_URL = os.environ.get("TEST_DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres")
SUPABASE = os.environ.get("SUPABASE_BIN", "supabase")
REPO_ROOT = Path(__file__).resolve().parents[2]
# Seeded by the households migration; owns every row from before it. See docs/milestones/05-database/03-households.md.
FIXED_HOUSEHOLD_ID = 1


def url_for(dbname: str) -> str:
    """ADMIN_URL with its database name replaced."""
    parts = urlsplit(ADMIN_URL)
    return urlunsplit(parts._replace(path=f"/{dbname}"))


def connect(url: str):
    import psycopg

    try:
        return psycopg.connect(url, autocommit=True, connect_timeout=5)
    except psycopg.OperationalError as e:
        raise RuntimeError(
            f"Postgres is not reachable at {url}. Start it from the repo root with `supabase start`"
            f" (or set TEST_DATABASE_URL). {e}"
        ) from e


def run_migrations(url: str, workdir: Path = REPO_ROOT) -> subprocess.CompletedProcess:
    """The migrate command, pointed at one database. Raises on a non-zero exit.

    `workdir` holds `supabase/migrations/`; the repo's by default.
    """
    result = subprocess.run(
        [SUPABASE, "migration", "up", f"--remote={url}", "--workdir", str(workdir)],
        stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=120,
    )
    if result.returncode != 0:
        raise RuntimeError(f"supabase migration up failed ({result.returncode}):\n{result.stdout}\n{result.stderr}")
    return result


def create_database(name: str, template: str | None = None) -> None:
    from psycopg import sql

    query = sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name))
    if template is not None:
        query = sql.SQL("{} TEMPLATE {}").format(query, sql.Identifier(template))
    with connect(ADMIN_URL) as conn:
        conn.execute(query)  # nosemgrep


def drop_database(name: str) -> None:
    from psycopg import sql

    with connect(ADMIN_URL) as conn:
        conn.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))  # nosemgrep


def new_name(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


# One open connection per database for emptying it between tests: opening a connection costs more
# (about 8 ms, password hashing) than the TRUNCATE itself (about 4 ms).
_reset_connections: dict[str, object] = {}


def empty_public_tables(url: str) -> None:
    """Empty every table in `public` and restart its identities, then put back the fixed household:
    as if just migrated.

    Fails (lock_timeout) instead of hanging when another connection still holds a table, e.g. a
    connection left open in a transaction by the code under test.
    """
    from psycopg import sql

    conn = _reset_connections.get(url)
    if conn is None or conn.closed:
        conn = _reset_connections[url] = connect(url)
        conn.execute("SET lock_timeout = '5s'")
    names = [row[0] for row in conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")]
    tables = [sql.Identifier("public", name) for name in names]
    with conn.transaction():
        if tables:
            conn.execute(sql.SQL("TRUNCATE {} RESTART IDENTITY CASCADE").format(sql.SQL(", ").join(tables)))  # nosemgrep
        if "households" in names:
            # Restarted identity: the first household is the fixed one, as after the migration.
            seeded = conn.execute("INSERT INTO households DEFAULT VALUES RETURNING id").fetchone()[0]
            assert seeded == FIXED_HOUSEHOLD_ID, seeded


def close_reset_connection(url: str) -> None:
    conn = _reset_connections.pop(url, None)
    if conn is not None:
        conn.close()


def query(url: str, statement: str, params=()) -> list[tuple]:
    """Run one statement on the database at `url` in its own committed transaction; the rows, if any.

    For tests that seed or inspect rows directly. Placeholders are psycopg's `%s`.
    """
    with connect(url) as conn:
        cur = conn.execute(statement, params)  # nosemgrep
        return cur.fetchall() if cur.description is not None else []
