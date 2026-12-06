import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.fakes import FakeGateway


@pytest.fixture
def gateway():
    return FakeGateway()


@pytest.fixture
def client(tmp_path, gateway):
    return TestClient(create_app(str(tmp_path / "test.db"), gateway))
