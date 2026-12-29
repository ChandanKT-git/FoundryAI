# Native email/password auth: register, login, cookie & Bearer sessions, logout, JWT validation
import os
import time
import uuid
from pathlib import Path

import jwt
import pytest
import requests
from dotenv import load_dotenv

from conftest import BASE_URL

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
SECRET = os.environ.get("AUTH_SECRET_KEY", "change-me-to-a-long-random-secret")


def _email() -> str:
    return f"auth.{uuid.uuid4().hex[:12]}@example.com"


class TestRegister:
    def test_register_sets_cookie_and_returns_user(self):
        email = _email()
        r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "Password123!", "name": "New User"})
        assert r.status_code == 201, r.text
        d = r.json()
        assert d["token_type"] == "bearer" and d["access_token"]
        assert d["user"]["email"] == email and d["user"]["name"] == "New User"
        assert d["user"]["id"] and d["user"]["created_at"]
        assert "password_hash" not in d["user"]
        cookie = r.headers.get("set-cookie", "")
        assert "foundry_session=" in cookie
        assert "HttpOnly" in cookie and "SameSite=lax" in cookie.replace("Lax", "lax")

    def test_duplicate_email_case_insensitive(self):
        email = _email()
        payload = {"email": email, "password": "Password123!"}
        assert requests.post(f"{BASE_URL}/api/auth/register", json=payload).status_code == 201
        r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email.upper(), "password": "Password123!"})
        assert r.status_code == 409

    @pytest.mark.parametrize("payload", [
        {"email": "short@example.com", "password": "short"},
        {"email": "not-an-email", "password": "Password123!"},
        {"email": "", "password": "Password123!"},
    ])
    def test_validation_errors(self, payload):
        r = requests.post(f"{BASE_URL}/api/auth/register", json=payload)
        assert r.status_code == 422


class TestLogin:
    def test_login_success_sets_cookie(self):
        email = _email()
        requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "Password123!"})
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "Password123!"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["user"]["email"] == email and d["access_token"]
        assert "foundry_session=" in r.headers.get("set-cookie", "")

    def test_wrong_password_and_unknown_email_401(self):
        email = _email()
        requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "Password123!"})
        wrong = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "WrongPassword1!"})
        unknown = requests.post(f"{BASE_URL}/api/auth/login", json={"email": _email(), "password": "Password123!"})
        assert wrong.status_code == 401 and unknown.status_code == 401
        assert wrong.json()["detail"] == unknown.json()["detail"] == "Invalid email or password"


class TestMe:
    def test_me_with_cookie_and_bearer(self):
        email = _email()
        reg = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "Password123!", "name": "Cookie Fan"})
        assert reg.status_code == 201
        token = reg.json()["access_token"]

        s = requests.Session()
        s.cookies.set("foundry_session", token)
        r = s.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code == 200, r.text
        assert r.json()["email"] == email and r.json()["name"] == "Cookie Fan"

        r = requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200 and r.json()["email"] == email

    def test_me_without_or_invalid_token_401(self):
        assert requests.get(f"{BASE_URL}/api/auth/me").status_code == 401
        email = _email()
        reg = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "Password123!"})
        token = reg.json()["access_token"]
        tampered = token[:-3] + ("abc" if not token.endswith("abc") else "xyz")
        assert requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401
        expired = jwt.encode({"sub": "user-id", "email": email, "exp": int(time.time()) - 60},
                             SECRET, algorithm="HS256")
        assert requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401


class TestLogout:
    def test_logout_clears_cookie(self):
        email = _email()
        s = requests.Session()
        reg = s.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "Password123!"})
        assert reg.status_code == 201
        assert s.get(f"{BASE_URL}/api/auth/me").status_code == 200
        r = s.post(f"{BASE_URL}/api/auth/logout")
        assert r.status_code == 200 and r.json()["ok"] is True
        assert "foundry_session=" in r.headers.get("set-cookie", "")
        assert s.get(f"{BASE_URL}/api/auth/me").status_code == 401
