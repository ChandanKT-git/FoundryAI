import os
from pathlib import Path
import pytest
import requests
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(ROOT_DIR / "frontend" / ".env")
BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8000").rstrip("/")
SAMPLE_PID = "21b2a60b-be4c-490b-83d5-fe54f3822298"


def _token(email: str, password: str = "TestPassword123!") -> str:
    r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": password, "name": email.split("@")[0]})
    if r.status_code == 409:
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password})
    r.raise_for_status()
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def token_a():
    return _token("forge.a@example.com")


@pytest.fixture(scope="session")
def token_b():
    return _token("forge.b@example.com")


@pytest.fixture
def client_a(token_a):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token_a}", "Content-Type": "application/json"})
    return s


@pytest.fixture
def client_b(token_b):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token_b}", "Content-Type": "application/json"})
    return s
