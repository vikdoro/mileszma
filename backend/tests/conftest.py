import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests import postgres
from tests.fakes import FakeGateway


@pytest.fixture
def gateway():
    return FakeGateway()


@pytest.fixture
def client(tmp_path, gateway):
    return TestClient(create_app(str(tmp_path / "test.db"), gateway))


@pytest.fixture(scope="session")
def pg_template():
    """Name of a database migrated once per session. Never connect to it: cloning needs it idle."""
    name = postgres.new_name("kifli_test_template")
    postgres.create_database(name)
    try:
        postgres.run_migrations(postgres.url_for(name))
        yield name
    finally:
        postgres.drop_database(name)


@pytest.fixture(scope="session")
def _pg_session_db(pg_template):
    name = postgres.new_name("kifli_test")
    postgres.create_database(name, template=pg_template)
    try:
        yield postgres.url_for(name)
    finally:
        postgres.drop_database(name)


@pytest.fixture
def pg_url(_pg_session_db):
    """URL of a migrated database whose tables are all empty, with identities restarted, when the test starts.

    Shared by the tests of a session, so a test using it must not change the schema, grants or
    migration history; use pg_fresh_url for that.
    """
    postgres.empty_public_tables(_pg_session_db)
    return _pg_session_db


@pytest.fixture
def pg_fresh_url(pg_template):
    """URL of a migrated database of this test's own, dropped afterwards."""
    name = postgres.new_name("kifli_test_fresh")
    postgres.create_database(name, template=pg_template)
    try:
        yield postgres.url_for(name)
    finally:
        postgres.drop_database(name)
